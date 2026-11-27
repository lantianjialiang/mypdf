import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Crop, Maximize, Minus, Plus, X } from 'lucide-react';
import type { PageState, Rect } from '../types';
import { normalizeRotation, pdfRectToScreenRect, screenRectToPdfRect } from '../lib/cropMath';
import { pageDimensions } from '../lib/pdfjs';
import { useDocStore } from '../store/useDocStore';
import { CanvasPage } from './CanvasPage';
import { TextEditor } from './TextEditor';
import { CropOverlay } from './CropOverlay';

export function PagePreview({ page, cropping, editingText, savingInline, onInlineSaving, onTextClose, onCancel, onApplied }: {
  page: PageState; cropping: boolean; editingText: boolean; savingInline: boolean; onInlineSaving: (saving: boolean) => void; onTextClose: () => void; onCancel: () => void; onApplied: () => void;
}) {
  const { pages, select, selectedIds, crop } = useDocStore();
  const index = pages.indexOf(page);
  const viewport = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 600, height: 600 });
  const [zoom, setZoom] = useState<'fit' | 'width' | number>('fit');
  const [ratio, setRatio] = useState(0);
  const [scope, setScope] = useState<'current' | 'selected' | 'all'>('current');
  const [rect, setRect] = useState<Rect>({ x: .1, y: .1, width: .8, height: .8 });
  const dimensions = pageDimensions(page, cropping);
  const widthFit = Math.max(120, bounds.width - 48);
  const heightFit = Math.max(120, bounds.height - 48) * dimensions.width / dimensions.height;
  const width = Math.max(1, zoom === 'fit' ? Math.min(widthFit, heightFit) : zoom === 'width' ? widthFit : dimensions.width * zoom);
  const height = width * dimensions.height / dimensions.width;
  const scale = width / dimensions.width;
  const rotation = normalizeRotation(page.originalRotation + page.rotation);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setBounds({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!cropping) return;
    setRatio(0);
    setScope('current');
    const full = pageDimensions(page, true);
    const existing = page.crop && pdfRectToScreenRect(page.crop, page.box, rotation);
    setRect(existing ? { x: existing.x / full.width, y: existing.y / full.height,
      width: existing.width / full.width, height: existing.height / full.height }
      : { x: .1, y: .1, width: .8, height: .8 });
  }, [cropping, page, rotation]);

  function applyCrop() {
    const screen = { x: rect.x * width, y: rect.y * height, width: rect.width * width, height: rect.height * height };
    crop(page, screenRectToPdfRect(screen, page.box, rotation, scale), scope);
    onApplied();
  }
  function changeRatio(value: number) {
    setRatio(value);
    if (!value) return;
    const w = Math.min(rect.width * width, rect.height * height * value);
    const h = w / value;
    setRect({ x: rect.x + (rect.width - w / width) / 2, y: rect.y + (rect.height - h / height) / 2,
      width: w / width, height: h / height });
  }

  useEffect(() => {
    if (!cropping) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
      if (event.key === 'Enter' && !(event.target instanceof HTMLElement && event.target.closest('button, input, select'))) {
        event.preventDefault();
        const screen = { x: rect.x * width, y: rect.y * height, width: rect.width * width, height: rect.height * height };
        crop(page, screenRectToPdfRect(screen, page.box, rotation, scale), scope);
        onApplied();
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [cropping, onCancel, onApplied, page, rect, width, height, rotation, scale, scope, crop]);

  const nextZoom = (delta: number) => setZoom(Math.min(4, Math.max(.1, Math.round((scale + delta) * 100) / 100)));
  return <>
    {editingText && <div className="crop-controls text-controls"><strong>编辑文字</strong>
      <span>点击页面中高亮的文字块进行替换。</span><button className="secondary" onClick={onTextClose}>退出文字编辑</button>
    </div>}
    {cropping && <div className="crop-controls">
      <strong><Crop size={16} />裁剪页面</strong>
      <label>比例 <select aria-label="裁剪比例" value={ratio} onChange={(event) => changeRatio(Number(event.target.value))}>
        <option value={0}>自由</option><option value={210 / 297}>A4</option><option value={1}>1:1</option><option value={16 / 9}>16:9</option>
      </select></label>
      <select aria-label="裁剪应用范围" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}>
        <option value="current">当前页</option><option value="selected">选中的页面（{selectedIds.length || 1}）</option><option value="all">全部页面</option>
      </select>
      <button className="icon-button" onClick={onCancel} title="取消裁剪" aria-label="取消裁剪"><X size={17} /></button>
      <button className="primary" onClick={applyCrop}><Check size={16} />应用裁剪</button>
      <p>视觉裁剪。裁剪框外的内容仍保留在导出的 PDF 中。</p>
    </div>}
    <div ref={viewport} className="preview-scroll">
      <div className="preview-inner">
        <div className="paper" style={{ width, height }}>
          <CanvasPage page={page} width={width} full={cropping} />
          {!cropping && <TextEditor key={page.id} page={page} rotation={rotation} scale={scale}
            advanced={editingText} onInlineSaving={onInlineSaving} onClose={onTextClose} />}
          {cropping && <CropOverlay width={width} height={height} rect={rect} ratio={ratio} onChange={setRect} />}
        </div>
      </div>
    </div>
    <div className="preview-controls">
      <div>
        <button className="icon-button" aria-label="上一页" title="上一页" disabled={cropping || editingText || savingInline || index === 0} onClick={() => select(pages[index - 1].id)}><ChevronLeft size={17} /></button>
        <span className="pagination">{index + 1} / {pages.length}</span>
        <button className="icon-button" aria-label="下一页" title="下一页" disabled={cropping || editingText || savingInline || index >= pages.length - 1} onClick={() => select(pages[index + 1].id)}><ChevronRight size={17} /></button>
      </div>
      <div>
        <button className="icon-button" aria-label="缩小" title="缩小" onClick={() => nextZoom(-.15)}><Minus size={16} /></button>
        <select aria-label="预览缩放" value={zoom === 'fit' || zoom === 'width' ? zoom : String(zoom)}
          onChange={(event) => { const value = event.target.value; setZoom(value === 'width' || value === 'fit' ? value : Number(value)); }}>
          <option value="fit">适应页面</option><option value="width">适应宽度</option>
          {[...new Set([.5, .75, 1, 1.25, 1.5, 2, ...(typeof zoom === 'number' ? [zoom] : [])])].sort((a, b) => a - b)
            .map((value) => <option value={value} key={value}>{Math.round(value * 100)}%</option>)}
        </select>
        <button className="icon-button" aria-label="放大" title="放大" onClick={() => nextZoom(.15)}><Plus size={16} /></button>
        <button className="icon-button fit-control" aria-label="适应页面" title="适应页面" onClick={() => setZoom('fit')}><Maximize size={15} /></button>
      </div>
    </div>
  </>;
}
