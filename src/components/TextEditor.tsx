import { useEffect, useRef, useState } from 'react';
import { Check, Type } from 'lucide-react';
import type { PageState, Rect, Rotation } from '../types';
import { pdfRectToScreenRect } from '../lib/cropMath';
import { getEditableText, previewNativeText, type EditableText } from '../lib/pdfjs';
import { useDocStore } from '../store/useDocStore';
import { Modal } from './Modal';

const fallbackFont = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';

function sampleColors(canvas: HTMLCanvasElement, box: Rect) {
  const rect = canvas.getBoundingClientRect();
  const scale = canvas.width / rect.width;
  const x = Math.max(0, Math.floor(box.x * scale));
  const y = Math.max(0, Math.floor(box.y * scale));
  const width = Math.min(canvas.width - x, Math.ceil(box.width * scale));
  const height = Math.min(canvas.height - y, Math.ceil(box.height * scale));
  const context = canvas.getContext('2d');
  if (!context || width < 3 || height < 3) return;
  const pixels = context.getImageData(x, y, width, height).data;
  const read = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    return [pixels[index], pixels[index + 1], pixels[index + 2]];
  };
  const edges = [read(0, 0), read(width - 1, 0), read(0, height - 1), read(width - 1, height - 1)];
  const background = [0, 1, 2].map((channel) => edges.map((color) => color[channel]).sort((a, b) => a - b)[1]);
  let ink = [22, 22, 22];
  let contrast = 0;
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const color = read(x, y);
      const distance = color.reduce((sum, value, index) => sum + (value - background[index]) ** 2, 0);
      if (distance > contrast) { contrast = distance; ink = color; }
    }
  }
  const hex = (color: number[]) => '#' + color.map((value) => value.toString(16).padStart(2, '0')).join('');
  return { background: hex(background), ink: hex(ink) };
}

export function TextEditor({ page, rotation, scale, advanced, onInlineSaving, onClose }: {
  page: PageState; rotation: Rotation; scale: number; advanced: boolean; onInlineSaving: (saving: boolean) => void; onClose: () => void;
}) {
  const patchText = useDocStore((state) => state.patchText);
  const [blocks, setBlocks] = useState<EditableText[] | null>(null);
  const [block, setBlock] = useState<EditableText | null>(null);
  const [text, setText] = useState('');
  const [background, setBackground] = useState('#ffffff');
  const [ink, setInk] = useState('#182033');
  const [customColors, setCustomColors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [inline, setInline] = useState(false);
  const inlineInput = useRef<HTMLInputElement>(null);
  const committing = useRef(false);

  useEffect(() => {
    let active = true;
    void getEditableText(page).then((items) => { if (active) setBlocks(items); }).catch(() => {
      if (active) { setBlocks([]); setError('无法读取此页的文字。'); }
    });
    return () => { active = false; };
  }, [page]);

  useEffect(() => {
    if (!inline) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target !== inlineInput.current) inlineInput.current?.blur();
    };
    window.addEventListener('pointerdown', dismiss, true);
    return () => window.removeEventListener('pointerdown', dismiss, true);
  }, [inline]);

  function begin(item: EditableText, target: HTMLButtonElement, box: Rect, direct: boolean) {
    if (block || committing.current) return;
    setError('');
    setBlock(item);
    setInline(direct);
    setText(page.textPatches?.find((patch) => patch.id === item.id)?.text ?? item.text);
    setCustomColors(false);
    const canvas = target.closest('.paper')?.querySelector('canvas');
    const colors = canvas && sampleColors(canvas, box);
    setBackground(colors?.background ?? '#ffffff');
    setInk(colors?.ink ?? '#161616');
  }

  function dismissInline() {
    setInline(false);
    setBlock(null);
  }

  async function apply() {
    if (!block || committing.current) return;
    const previous = page.textPatches?.find((patch) => patch.id === block.id)?.text ?? block.text;
    if (inline && previous === text) { dismissInline(); return; }
    committing.current = true;
    if (inline) onInlineSaving(true);
    setSaving(true);
    try {
      const { rect, baseline } = block;
      const density = Math.min(4, 3072 / Math.max(rect.width, rect.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(rect.width * density));
      canvas.height = Math.max(1, Math.ceil(rect.height * density));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法生成文字替换。');
      context.scale(canvas.width / rect.width, canvas.height / rect.height);
      context.fillStyle = background;
      context.fillRect(0, 0, rect.width, rect.height);
      context.fillStyle = ink;
      const size = rect.height / 1.19;
      const fontForSize = (value: number) => `${block.italic} ${block.weight} ${value}px ${block.family}, ${fallbackFont}`;
      context.font = fontForSize(size);
      const inset = Math.min(rect.width / 8, rect.height * .035);
      const measured = context.measureText(text).width;
      if (measured > rect.width - inset * 2) context.font = fontForSize(size * (rect.width - inset * 2) / measured);
      context.fillText(text, inset, rect.height - baseline);
      const patch = { id: block.id, rect, text, original: block.text, rightLimit: block.rightLimit, image: canvas.toDataURL('image/png') };
      const previewRect = !customColors && text.trim() ? await previewNativeText(page, patch, canvas) : null;
      patchText(page.id, { ...patch, native: !!previewRect, previewRect: previewRect ?? undefined,
        image: previewRect ? canvas.toDataURL('image/png') : patch.image });
      if (!inline) { setBlock(null); onClose(); }
    } catch {
      setError('无法保存文字替换。');
    } finally {
      if (inline) { dismissInline(); onInlineSaving(false); }
      committing.current = false;
      setSaving(false);
    }
  }

  const editBox = block && inline ? pdfRectToScreenRect(block.rect, page.crop ?? page.box, rotation, scale) : null;
  const visible = page.crop ?? page.box;
  const pageWidth = (rotation % 180 ? visible.height : visible.width) * scale;
  const pageHeight = (rotation % 180 ? visible.width : visible.height) * scale;
  const inputWidth = editBox ? Math.min(pageWidth, Math.max(editBox.width + 12, 170)) : 170;
  return <>
    <div className={advanced ? 'text-overlay' : 'text-overlay text-overlay-direct'} aria-label="可替换文字">
      {blocks?.map((item) => {
        const { x, y, width, height } = pdfRectToScreenRect(item.rect, page.crop ?? page.box, rotation, scale);
        const previous = page.textPatches?.find((patch) => patch.id === item.id);
        return <button key={item.id} className="text-target" style={{ left: x, top: y, width, height }}
          aria-label={`替换文字：${previous?.text ?? item.text}`} title={previous?.text ?? item.text}
          tabIndex={advanced ? 0 : -1}
          onClick={(event) => { if (advanced) begin(item, event.currentTarget, { x, y, width, height }, false); }}
          onDoubleClick={(event) => { if (!advanced) begin(item, event.currentTarget, { x, y, width, height }, true); }} />;
      })}
    </div>
    {editBox && <input ref={inlineInput} autoFocus className="inline-text-field" aria-label="就地编辑文字"
      spellCheck={false} readOnly={saving} maxLength={500} value={text}
      style={{ left: Math.max(0, Math.min(editBox.x, pageWidth - inputWidth)),
        top: Math.max(0, Math.min(editBox.y, pageHeight - 34)), width: inputWidth }}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setText(event.target.value)} onBlur={() => void apply()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); void apply(); }
        if (event.key === 'Escape' && !saving) { event.preventDefault(); dismissInline(); }
      }} />}
    {((advanced && !blocks?.length) || error) && !block && <div className="text-status" role="status">
      {error || (blocks ? '此页没有找到可替换的横排文字。扫描件需要先进行 OCR。' : '正在识别页面文字…')}
    </div>}
    {block && !inline && <Modal title="替换页面文字" disabled={saving} onClose={() => setBlock(null)}>
      <form onSubmit={(event) => { event.preventDefault(); void apply(); }}>
        <label className="form-field">替换内容
          <input autoFocus maxLength={500} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <div className="text-colors">
          <label>背景色<input type="color" value={background} onChange={(event) => { setBackground(event.target.value); setCustomColors(true); }} /></label>
          <label>文字颜色<input type="color" value={ink} onChange={(event) => { setInk(event.target.value); setCustomColors(true); }} /></label>
        </div>
        <p className="dialog-hint"><Type size={14} /> 优先沿用原字体、字号和颜色。原字体缺字或空间不足时，使用匹配样式的图像替换。</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button className="secondary" type="button" disabled={saving} onClick={() => setBlock(null)}>取消</button>
          <button className="primary" type="submit" disabled={saving}><Check size={17} />{saving ? '正在匹配样式…' : '应用替换'}</button>
        </div>
      </form>
    </Modal>}
  </>;
}
