import { ArrowDown, ArrowUp, FileText, Plus, Trash2 } from 'lucide-react';
import { useDocStore } from '../store/useDocStore';
import { Modal } from './Modal';

export function FileManager({ onClose, onAdd, onRemove, onClear }: {
  onClose: () => void; onAdd: () => void; onRemove: (id: string) => void; onClear: () => void;
}) {
  const { pages, sources, currentId, select, moveSource } = useDocStore();
  const groups = new Map<string, typeof pages>();
  for (const page of pages) {
    const group = groups.get(page.sourceId) ?? [];
    group.push(page);
    groups.set(page.sourceId, group);
  }
  const files = [...groups].flatMap(([id, items]) => {
    const source = sources.find((entry) => entry.id === id);
    return source ? [{ source, items }] : [];
  });
  return <Modal title={`文件管理（${files.length}）`} onClose={onClose}>
    {files.length ? <ul className="source-list">
      {files.map(({ source, items }, index) => <li key={source.id}
        className={items.some((page) => page.id === currentId) ? 'source-current' : undefined}>
        <button className="source-jump" title={source.name} onClick={() => { select(items[0].id); onClose(); }}>
          <FileText size={16} /><span><strong>{source.name}</strong><small>{items.length} 页 · 跳转到首页</small></span>
        </button>
        <button className="icon-button" aria-label={`上移 ${source.name}`} title="上移整个文件" disabled={index === 0}
          onClick={() => moveSource(source.id, -1)}><ArrowUp size={15} /></button>
        <button className="icon-button" aria-label={`下移 ${source.name}`} title="下移整个文件" disabled={index === files.length - 1}
          onClick={() => moveSource(source.id, 1)}><ArrowDown size={15} /></button>
        <button className="icon-button" aria-label={`移除 ${source.name}`} title="移除该文件的所有页面"
          onClick={() => onRemove(source.id)}><Trash2 size={15} /></button>
      </li>)}
    </ul> : <p className="dialog-hint">当前没有 PDF 源文件。</p>}
    <div className="modal-actions"><button className="secondary" onClick={onClear}><Trash2 size={16} />清空工作区</button><button className="primary" onClick={onAdd}><Plus size={17} />添加 PDF</button></div>
  </Modal>;
}
