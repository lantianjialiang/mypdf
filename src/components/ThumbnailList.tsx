import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FileStack, GripVertical, LayoutGrid, Plus } from 'lucide-react';
import { useDocStore } from '../store/useDocStore';
import { CanvasPage } from './CanvasPage';
import { pageDimensions } from '../lib/pdfjs';
import type { PageState } from '../types';

function Thumbnail({ page, index, locked, onContext }: {
  page: PageState; index: number; locked: boolean; onContext: (event: MouseEvent, id: string) => void;
}) {
  const select = useDocStore((state) => state.select);
  const current = useDocStore((state) => state.currentId === page.id);
  const selected = useDocStore((state) => state.selectedIds.includes(page.id));
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: page.id, disabled: locked });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '90px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  const dim = pageDimensions(page);
  const width = Math.min(136, 110 * dim.width / dim.height);
  return <div ref={setNodeRef} className={`thumbnail ${selected ? 'selected' : ''} ${current ? 'current' : ''}`}
    style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 2 : undefined }}
    onContextMenu={(event) => { if (!locked) onContext(event, page.id); }}>
    <button className="thumb-page" type="button" ref={ref} disabled={locked}
      onClick={(event) => select(page.id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'add' : undefined)}
      aria-label={`第 ${index + 1} 页`} aria-pressed={selected} aria-current={current ? 'page' : undefined}>
      <div className="thumb-frame">{visible && <CanvasPage page={page} width={width} />}</div>
      <span className="page-number">{index + 1}</span>
    </button>
    <button type="button" {...attributes} {...listeners} className="drag-handle" disabled={locked}
      aria-label={`拖动第 ${index + 1} 页排序`} title="拖动排序"><GripVertical size={15} /></button>
  </div>;
}

export function ThumbnailList({ locked, onAdd, onContext }: {
  locked: boolean; onAdd: () => void; onContext: (event: MouseEvent, id: string) => void;
}) {
  const { pages, selectedIds, reorder } = useDocStore();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  return <aside className="sidebar" aria-label="页面缩略图">
    <div className="sidebar-header"><LayoutGrid size={16} /><strong>页面</strong><span className="count">{pages.length}</span>
      <button className="icon-button sidebar-add" onClick={onAdd} disabled={locked} aria-label="添加 PDF" title="添加 PDF"><Plus size={17} /></button>
    </div>
    {pages.length ? <div className="thumb-list">
      <DndContext sensors={sensors} collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => { if (over) reorder(String(active.id), String(over.id)); }}>
        <SortableContext items={pages.map((page) => page.id)} strategy={verticalListSortingStrategy}>
          {pages.map((page, index) => <Thumbnail key={page.id} page={page} index={index} locked={locked} onContext={onContext} />)}
        </SortableContext>
      </DndContext>
    </div> : <div className="sidebar-empty"><span><FileStack size={22} strokeWidth={1.5} /></span><strong>暂无页面</strong><p>打开 PDF 后在这里浏览页面</p></div>}
    {pages.length > 0 && <div className="sidebar-footer">{selectedIds.length ? `已选 ${selectedIds.length} 页` : '点击缩略图选择页面'}<span>Shift / Ctrl 多选</span></div>}
  </aside>;
}
