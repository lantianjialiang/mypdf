import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, FileStack, ImagePlus, LockOpen, Merge, Scissors, FileText, FolderOpen, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { ExportDialog } from './components/ExportDialog';
import { FileManager } from './components/FileManager';
import { ImagesToPdfDialog } from './components/ImagesToPdfDialog';
import { RemovePdfPasswordDialog } from './components/RemovePdfPasswordDialog';
import type { InsertPosition } from './types';
import { FileDropZone } from './components/FileDropZone';
import { Modal } from './components/Modal';
import { PagePreview } from './components/PagePreview';
import { ThumbnailList } from './components/ThumbnailList';
import { Toolbar } from './components/Toolbar';
import { openPdf, releasePdf } from './lib/pdfjs';
import { isSupportedImage } from './lib/imagePdf';
import { useDocStore } from './store/useDocStore';

export default function App() {
  const store = useDocStore();
  const fileInput = useRef<HTMLInputElement>(null);
  const opening = useRef(false);
  const dragDepth = useRef(0);
  const [busy, setBusy] = useState('');
  const [dragging, setDragging] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [dialog, setDialog] = useState<'export' | 'blank' | 'files' | 'insert' | 'clear' | 'merge' | 'split' | 'images' | 'unlock' | null>(null);
  const [pending, setPending] = useState<File[]>([]);
  const [pendingImages, setPendingImages] = useState<File[]>([]);
  const [position, setPosition] = useState<InsertPosition>('after');
  const [editingText, setEditingText] = useState(false);
  const [savingInline, setSavingInline] = useState(false);
  const [blankSize, setBlankSize] = useState<'current' | 'a4' | 'letter'>('current');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [context, setContext] = useState<{ x: number; y: number; ids: string[] } | null>(null);
  const page = store.pages.find((item) => item.id === store.currentId);
  const dirty = store.pages !== store.saved;
  const blocked = !!busy || !!dialog || cropping || editingText || savingInline;
  const fileCount = new Set(store.pages.map((item) => item.sourceId).filter(Boolean)).size;
  const title = store.sources.find((source) => source.id === page?.sourceId)?.name ?? '空白页';

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.error ? 7500 : 3500);
    return () => clearTimeout(timer);
  }, [message]);

  function remove(ids?: string[]) {
    if (!useDocStore.getState().remove(ids)) setMessage({ text: '文档至少要保留一页。', error: true });
  }

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContext(null);
        if (editingText && !document.querySelector('dialog[open]')) setEditingText(false);
      }
      if (blocked || !useDocStore.getState().pages.length) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const doc = useDocStore.getState();
      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && key === 'z') { if (event.shiftKey) doc.redo(); else doc.undo(); }
      else if (modifier && key === 'y') doc.redo();
      else if (modifier && key === 'a') doc.selectAll();
      else if (!modifier && !event.altKey && key === 'r') doc.rotate(event.shiftKey ? -90 : 90);
      else if (key === 'delete') remove();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [blocked, editingText]);

  async function load(files: File[], position: InsertPosition) {
    if (!files.length || opening.current) return;
    const previous = useDocStore.getState();
    const append = !!previous.pages.length;
    opening.current = true;
    setMessage(null);
    const opened: Awaited<ReturnType<typeof openPdf>>[] = [];
    try {
      for (const [index, file] of files.entries()) {
        setBusy(`正在读取 ${index + 1} / ${files.length} · ${file.name}`);
        try {
          opened.push(await openPdf(file));
        } catch (error) {
          throw new Error(file.name + ' · ' + (error instanceof Error ? error.message : '读取失败。'));
        }
      }
      previous.open(opened.map((item) => item.source), opened.flatMap((item) => item.pages), append, position);
      if (files.length > 1 || (append && previous.pages.length)) setMessage({ text: `已添加 ${files.length} 个 PDF 文件` });
    } catch (error) {
      opened.forEach((item) => releasePdf(item.source.id));
      setMessage({ text: error instanceof Error ? error.message : '无法打开文件。', error: true });
    } finally {
      opening.current = false;
      setBusy('');
    }
  }

  function pick() {
    fileInput.current?.click();
  }

  function queueFiles(files: File[]) {
    if (!files.length || opening.current) return;
    setDialog(null);
    const images = files.filter(isSupportedImage);
    const pdfs = files.filter((file) => !isSupportedImage(file));
    if (images.length) {
      setPendingImages(images);
      setDialog('images');
      if (pdfs.length) setMessage({ text: '图片和 PDF 请分开添加，已打开图片合成。', error: true });
      return;
    }
    if (!useDocStore.getState().pages.length) {
      void load(files, 'end');
      return;
    }
    if (pdfs.some((file) => !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf')) {
      setMessage({ text: '请选择有效的 PDF 文件。', error: true });
      return;
    }
    setPosition('after');
    setPending(pdfs);
    setDialog('insert');
  }

  function openImages() {
    setPendingImages([]);
    setDialog('images');
  }

  function clearWorkspace() {
    const current = useDocStore.getState();
    current.open([], [], false);
    current.sources.forEach((source) => releasePdf(source.id));
    setPending([]);
    setContext(null);
    setMessage(null);
    setDialog(null);
  }

  function removeSource(id: string) {
    const ids = store.pages.filter((item) => item.sourceId === id).map((item) => item.id);
    if (store.remove(ids)) return;
    if (dirty) setDialog('clear');
    else clearWorkspace();
  }

  function onFileDrag(event: DragEvent, entering: boolean) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current + (entering ? 1 : -1));
    setDragging(dragDepth.current > 0 && !blocked);
  }

  function showContext(event: MouseEvent, id: string) {
    event.preventDefault();
    const ids = store.selectedIds.includes(id) ? store.selectedIds : [id];
    if (!store.selectedIds.includes(id)) store.select(id);
    setContext({ x: Math.max(8, Math.min(event.clientX, window.innerWidth - 168)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 52)), ids });
  }

  return <div className="app-shell" onClick={() => { if (context) setContext(null); }}
    onDragEnter={(event) => onFileDrag(event, true)} onDragLeave={(event) => onFileDrag(event, false)}
    onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault(); event.dataTransfer.dropEffect = blocked ? 'none' : 'copy';
    } }} onDrop={(event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      setDragging(false);
      dragDepth.current = 0;
      if (!blocked) queueFiles(Array.from(event.dataTransfer.files));
    }}>
    <input hidden ref={fileInput} type="file" accept="application/pdf,.pdf,image/*" multiple aria-label="选择本地 PDF 或图片"
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        queueFiles(files);
      }} />
    <header className="app-header">
      <div className="brand"><div className="brand-icon"><FileText size={22} strokeWidth={2.1} /></div>
        <div><strong>PDF 工坊</strong><span>本地 PDF 编辑器</span></div>
      </div>
      <div className="header-actions">
        <button className="secondary" disabled={blocked} onClick={pick}><FolderOpen size={17} /><span>{page ? '添加文件' : '打开文件'}</span></button>
        <button className="primary" disabled={!page || blocked} onClick={() => setDialog('export')}><Download size={17} /><span>导出 PDF</span></button>
      </div>
    </header>
    <div className="workspace-actions">
      <button className="secondary" disabled={blocked} onClick={() => { if (fileCount >= 2) setDialog('merge'); else pick(); }}><Merge size={16} />合并 PDF</button>
      <button className="secondary" disabled={blocked || store.pages.length < 2} onClick={() => setDialog('split')}><Scissors size={16} />拆分 PDF</button>
      <button className="secondary" disabled={blocked} onClick={openImages}><ImagePlus size={16} />图片合成 PDF</button>
      <button className="secondary" disabled={blocked} onClick={() => { setMessage(null); setDialog('unlock'); }}><LockOpen size={16} />移除 PDF 密码</button>
      {page && <button className="secondary clear-workspace" disabled={blocked} onClick={() => setDialog('clear')}><Trash2 size={16} />清空工作区</button>}
    </div>
    <Toolbar blocked={blocked} onText={() => setEditingText(true)} onCrop={() => setCropping(true)} onRemove={() => remove()}
      onBlank={() => { setBlankSize('current'); setDialog('blank'); }} />
    <div className="editor">
      <ThumbnailList locked={blocked} onAdd={pick} onContext={showContext} />
      <main className="workspace">
        <div className="workspace-header">
          <FileText size={16} />
          <span className="file-title" title={page ? title : undefined}>{page ? title : 'PDF 预览'}</span>
          {page && <span className="document-count">{store.pages.length} 页</span>}
          {page && <button className="file-count secondary" onClick={() => setDialog('files')} disabled={blocked}><FileStack size={15} />{fileCount} 个文件</button>}
          {dirty && <span className="dirty-dot" title="有未导出的修改" aria-label="有未导出的修改" />}
        </div>
        {page ? <PagePreview page={page} cropping={cropping} editingText={editingText} savingInline={savingInline} onInlineSaving={setSavingInline} onTextClose={() => setEditingText(false)} onCancel={() => setCropping(false)} onApplied={() => setCropping(false)} />
          : <FileDropZone onOpen={pick} onImages={openImages} busy={!!busy} dragging={dragging} />}
        {dragging && page && <div className="drop-indicator"><Plus size={24} />松开以添加 PDF</div>}
        {busy && <div className="loading-indicator" role="status"><span className="mini-spinner" />{busy}</div>}
      </main>
    </div>
    <footer className="status-bar">
      <div><span className={`status-dot ${page ? 'live' : ''}`} />{busy ? '正在读取' : page ? dirty ? '有未导出的修改' : '文档已就绪' : '未打开文档'}</div>
      <div><ShieldCheck size={14} />仅在本机处理</div>
    </footer>
    {context && <div className="context-menu" style={{ left: context.x, top: context.y }}>
      <button autoFocus onClick={() => { remove(context.ids); setContext(null); }}><Trash2 size={15} />删除{context.ids.length > 1 ? '选中页面' : '此页'}</button>
    </div>}
    {message && <div className={`toast ${message.error ? 'toast-error' : ''}`} role={message.error ? 'alert' : 'status'}>
      {message.error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}<span>{message.text}</span>
      <button className="icon-button" aria-label="关闭提示" onClick={() => setMessage(null)}><X size={16} /></button>
    </div>}
    {(dialog === 'export' || dialog === 'merge' || dialog === 'split') && <ExportDialog intent={dialog} onClose={() => setDialog(null)} onSuccess={(name) => {
      setDialog(null); setMessage({ text: '已下载 ' + name });
    }} />}
    {dialog === 'images' && <ImagesToPdfDialog initialFiles={pendingImages} onClose={() => { setDialog(null); setPendingImages([]); }}
      onAddToWorkspace={(file) => { setPendingImages([]); void load([file], 'end'); }} />}
    {dialog === 'unlock' && <RemovePdfPasswordDialog onClose={() => setDialog(null)} onSuccess={(name) => {
      setDialog(null); setMessage({ text: '已下载 ' + name });
    }} />}
    {dialog === 'files' && <FileManager onClose={() => setDialog(null)} onAdd={pick} onRemove={removeSource} onClear={() => setDialog('clear')} />}
    {dialog === 'clear' && <Modal title="清空工作区" onClose={() => setDialog(null)}>
      <p className="dialog-hint">{dirty ? '所有文件和未导出的修改都将从工作区清除。' : '所有文件将从工作区清除。'}本机的原始 PDF 文件会保留。</p>
      <div className="modal-actions"><button className="secondary" onClick={() => setDialog(null)}>取消</button>
        <button className="primary" onClick={clearWorkspace}>确认清空</button></div>
    </Modal>}
    {dialog === 'insert' && <Modal title="插入 PDF 文件" onClose={() => { setDialog(null); setPending([]); }}>
      <form onSubmit={(event) => { event.preventDefault(); setDialog(null); setPending([]); void load(pending, position); }}>
        <p className="dialog-hint">已选择 {pending.length} 个文件，按选择顺序插入。</p>
        <label className="form-field insertion-position">插入位置<select value={position} onChange={(event) => setPosition(event.target.value as InsertPosition)}>
          <option value="before">当前页之前</option><option value="after">当前页之后</option><option value="end">文档末尾</option>
        </select></label>
        <div className="modal-actions"><button className="secondary" type="button" onClick={() => { setDialog(null); setPending([]); }}>取消</button>
          <button className="primary" type="submit"><Plus size={17} />插入文件</button></div>
      </form>
    </Modal>}
    {dialog === 'blank' && <Modal title="插入空白页" onClose={() => setDialog(null)}>
      <form onSubmit={(event) => { event.preventDefault(); store.insertBlank(blankSize); setDialog(null); }}>
        <label className="form-field">页面尺寸<select value={blankSize} onChange={(event) => setBlankSize(event.target.value as typeof blankSize)}>
          <option value="current">与当前页相同</option><option value="a4">A4</option><option value="letter">Letter</option>
        </select></label>
        <p className="dialog-hint">空白页将插入当前页之后。</p>
        <div className="modal-actions"><button className="secondary" type="button" onClick={() => setDialog(null)}>取消</button>
          <button className="primary" type="submit"><Plus size={17} />插入页面</button></div>
      </form>
    </Modal>}
  </div>;
}
