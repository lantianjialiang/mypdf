import { useEffect, useRef, useState, type FormEvent } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, Download, FilePlus2, GripVertical, ImagePlus, RotateCw, Trash2 } from 'lucide-react';
import { buildImagesPdf, readImageFile, releaseImage, type ImageEntry } from '../lib/imagePdf';
import { layoutImage, type FitChoice, type FitMode, type PageOptions, type PageOrientation, type PageSizeKey } from '../lib/imageLayout';
import { download } from '../lib/download';
import type { Rotation } from '../types';
import { Modal } from './Modal';

const ROTATIONS: Rotation[] = [0, 90, 180, 270];

function PageThumb({ entry, options }: { entry: ImageEntry; options: PageOptions }) {
  const place = layoutImage({ width: entry.width, height: entry.height, rotation: entry.rotation, scale: entry.scale, fit: entry.fit }, options);
  const width = 92;
  const height = Math.max(26, Math.min(132, width * place.pageHeight / place.pageWidth));
  const unit = width / place.pageWidth;
  const turned = entry.rotation % 180 !== 0;
  return <div className="image-page" style={{ width, height }} title={`页面 ${Math.round(place.pageWidth)} × ${Math.round(place.pageHeight)} pt`}>
    <img src={entry.preview} alt="" draggable={false} style={{
      position: 'absolute',
      left: (place.x + place.width / 2) * unit,
      top: height - (place.y + place.height / 2) * unit,
      width: (turned ? place.height : place.width) * unit,
      height: (turned ? place.width : place.height) * unit,
      transform: `translate(-50%, -50%) rotate(${entry.rotation}deg)`,
    }} />
  </div>;
}

function ImageRow({ entry, index, total, options, locked, onChange, onMove, onRemove }: {
  entry: ImageEntry; index: number; total: number; options: PageOptions; locked: boolean;
  onChange: (patch: Partial<ImageEntry>) => void; onMove: (direction: -1 | 1) => void; onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id, disabled: locked });
  return <li ref={setNodeRef} className={`image-row ${isDragging ? 'is-dragging' : ''}`}
    style={{ transform: CSS.Transform.toString(transform), transition }}>
    <button type="button" className="drag-handle" {...attributes} {...listeners} disabled={locked}
      aria-label={`拖动第 ${index + 1} 张图片排序`} title="拖动排序"><GripVertical size={15} /></button>
    <span className="image-index">{index + 1}</span>
    <PageThumb entry={entry} options={options} />
    <div className="image-info">
      <strong title={entry.name}>{entry.name}</strong>
      <small>{entry.width} × {entry.height} 像素</small>
      <div className="image-controls">
        <label>缩放<input type="number" min={1} max={400} step={1} value={entry.scale} disabled={locked}
          onChange={(event) => onChange({ scale: Number(event.target.value) || 100 })} /><span>%</span></label>
        <label>适应<select value={entry.fit} disabled={locked} onChange={(event) => onChange({ fit: event.target.value as FitChoice })}>
          <option value="default">跟随默认</option><option value="contain">完整显示</option>
          <option value="cover">铺满页面</option><option value="actual">原始大小</option>
        </select></label>
        <button type="button" className="icon-button" disabled={locked} onClick={() => onChange({ rotation: ROTATIONS[(ROTATIONS.indexOf(entry.rotation) + 1) % 4] })}
          aria-label={`旋转 ${entry.name}`} title={`旋转（当前 ${entry.rotation}°）`}><RotateCw size={15} /></button>
        <button type="button" className="icon-button" disabled={locked || index === 0} onClick={() => onMove(-1)}
          aria-label={`上移 ${entry.name}`} title="上移"><ArrowUp size={15} /></button>
        <button type="button" className="icon-button" disabled={locked || index === total - 1} onClick={() => onMove(1)}
          aria-label={`下移 ${entry.name}`} title="下移"><ArrowDown size={15} /></button>
        <button type="button" className="icon-button" disabled={locked} onClick={onRemove}
          aria-label={`移除 ${entry.name}`} title="移除"><Trash2 size={15} /></button>
      </div>
    </div>
  </li>;
}

export function ImagesToPdfDialog({ initialFiles = [], onClose, onAddToWorkspace }: {
  initialFiles?: File[]; onClose: () => void; onAddToWorkspace: (file: File) => void;
}) {
  const [entries, setEntries] = useState<ImageEntry[]>([]);
  const [options, setOptions] = useState<PageOptions>({
    pageSize: 'a4', customWidth: 210, customHeight: 297, orientation: 'auto', margin: 10, fit: 'contain',
  });
  const [name, setName] = useState('图片合成.pdf');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [dropping, setDropping] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  useEffect(() => () => entriesRef.current.forEach(releaseImage), []);

  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !initialFiles.length) return;
    seeded.current = true;
    void addFiles(initialFiles);
  }, [initialFiles]);

  async function addFiles(files: File[]) {
    const picked = files.filter((file) => file.size > 0);
    if (!picked.length) return;
    setError('');
    const added: ImageEntry[] = [];
    const failed: string[] = [];
    for (const file of picked) {
      try {
        added.push(await readImageFile(file));
      } catch (reason) {
        failed.push(file.name + '（' + (reason instanceof Error ? reason.message : '读取失败') + '）');
      }
    }
    setEntries((current) => [...current, ...added]);
    if (failed.length) setError('未能添加：' + failed.join('、'));
    else if (added.length > 1) setName(added[0].name.replace(/\.[^.]+$/, '') + ' 等 ' + added.length + ' 张.pdf');
    else if (added.length === 1) setName(added[0].name.replace(/\.[^.]+$/, '') + '.pdf');
  }

  function patch(id: string, change: Partial<ImageEntry>) {
    setEntries((current) => current.map((entry) => entry.id === id ? { ...entry, ...change } : entry));
  }

  function move(id: string, direction: -1 | 1) {
    setEntries((current) => {
      const index = current.findIndex((entry) => entry.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function remove(id: string) {
    setEntries((current) => {
      const found = current.find((entry) => entry.id === id);
      if (found) releaseImage(found);
      return current.filter((entry) => entry.id !== id);
    });
  }

  function reorder(active: string, over: string) {
    setEntries((current) => {
      const from = current.findIndex((entry) => entry.id === active);
      const to = current.findIndex((entry) => entry.id === over);
      if (from < 0 || to < 0 || from === to) return current;
      const next = [...current];
      next.splice(to, 0, next.splice(from, 1)[0]);
      return next;
    });
  }

  const cancelled = useRef(false);

  function close() {
    cancelled.current = true;
    entriesRef.current.forEach(releaseImage);
    setEntries([]);
    onClose();
  }

  async function generate(event: FormEvent, target: 'download' | 'workspace') {
    event.preventDefault();
    if (progress !== null) return;
    setError('');
    const stem = name.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\.pdf$/i, '').trim();
    if (!stem) { setError('请输入文件名。'); return; }
    if (!entries.length) { setError('请至少添加一张图片。'); return; }
    cancelled.current = false;
    setProgress(0);
    try {
      const bytes = await buildImagesPdf(entries, options, setProgress);
      if (cancelled.current) return;
      const fileName = stem + '.pdf';
      if (target === 'download') {
        download(bytes, fileName, 'application/pdf');
        close();
      } else {
        close();
        onAddToWorkspace(new File([bytes], fileName, { type: 'application/pdf' }));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '生成 PDF 失败。');
    } finally {
      setProgress(null);
    }
  }

  const locked = progress !== null;
  const presetDisabled = options.pageSize === 'original';

  return <Modal title="图片合成 PDF" onClose={close} disabled={locked} wide>
    <form onSubmit={(event) => generate(event, 'download')}>
      <div className="image-dialog-body">
        <div className="image-dropzone" data-dragging={dropping || undefined}
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true); } }}
          onDragLeave={() => setDropping(false)}
          onDrop={(event) => { event.preventDefault(); setDropping(false); if (!locked) void addFiles(Array.from(event.dataTransfer.files)); }}>
          <ImagePlus size={22} />
          <span>把图片拖到这里，或<button type="button" className="link-button" disabled={locked} onClick={() => input.current?.click()}>选择图片</button></span>
          <small>按添加顺序排列，之后可拖动或用上下按钮调整</small>
          <input ref={input} hidden type="file" accept="image/*" multiple aria-label="选择图片"
            onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; void addFiles(files); }} />
        </div>

        <div className="image-options">
          <label className="form-field">页面尺寸<select value={options.pageSize} disabled={locked}
            onChange={(event) => setOptions({ ...options, pageSize: event.target.value as PageSizeKey })}>
            <option value="a4">A4</option><option value="letter">Letter</option><option value="a3">A3</option>
            <option value="original">按图片原始尺寸</option><option value="custom">自定义</option>
          </select></label>
          {options.pageSize === 'custom' && <>
            <label className="form-field">宽（毫米）<input type="number" min={10} max={2000} value={options.customWidth} disabled={locked}
              onChange={(event) => setOptions({ ...options, customWidth: Number(event.target.value) || 0 })} /></label>
            <label className="form-field">高（毫米）<input type="number" min={10} max={2000} value={options.customHeight} disabled={locked}
              onChange={(event) => setOptions({ ...options, customHeight: Number(event.target.value) || 0 })} /></label>
          </>}
          <label className="form-field">方向<select value={options.orientation} disabled={locked || presetDisabled}
            onChange={(event) => setOptions({ ...options, orientation: event.target.value as PageOrientation })}>
            <option value="auto">按图片自动</option><option value="portrait">纵向</option><option value="landscape">横向</option>
          </select></label>
          <label className="form-field">页边距（毫米）<input type="number" min={0} max={100} value={options.margin} disabled={locked}
            onChange={(event) => setOptions({ ...options, margin: Number(event.target.value) || 0 })} /></label>
          <label className="form-field">默认适应<select value={options.fit} disabled={locked || presetDisabled}
            onChange={(event) => setOptions({ ...options, fit: event.target.value as FitMode })}>
            <option value="contain">完整显示</option><option value="cover">铺满页面</option><option value="actual">原始大小</option>
          </select></label>
          <label className="form-field">文件名<input value={name} disabled={locked} onChange={(event) => setName(event.target.value)} required /></label>
        </div>

        {entries.length ? <ul className="image-list">
          <DndContext sensors={sensors} collisionDetection={closestCenter}
            onDragEnd={({ active, over }) => { if (over) reorder(String(active.id), String(over.id)); }}>
            <SortableContext items={entries.map((entry) => entry.id)} strategy={verticalListSortingStrategy}>
              {entries.map((entry, index) => <ImageRow key={entry.id} entry={entry} index={index} total={entries.length}
                options={options} locked={locked} onChange={(change) => patch(entry.id, change)}
                onMove={(direction) => move(entry.id, direction)} onRemove={() => remove(entry.id)} />)}
            </SortableContext>
          </DndContext>
        </ul> : <p className="dialog-hint image-empty">还没有图片。支持 JPG、PNG、WebP、GIF、BMP、AVIF。</p>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {progress !== null && <progress aria-label="生成进度" value={progress} max={1} />}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={close}>{locked ? '取消生成' : '取消'}</button>
        <button type="button" className="secondary" disabled={locked || !entries.length} onClick={(event) => void generate(event, 'workspace')}>
          <FilePlus2 size={17} />加入工作区</button>
        <button type="submit" className="primary" disabled={locked || !entries.length}>
          <Download size={17} />{locked ? `正在生成 ${Math.round((progress ?? 0) * 100)}%` : '下载 PDF'}</button>
      </div>
    </form>
  </Modal>;
}
