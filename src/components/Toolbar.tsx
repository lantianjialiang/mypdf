import {
  Crop, FilePlus2, FlipHorizontal2, Redo2, RotateCcw, RotateCw, ScanLine, Trash2, Type, Undo2,
} from 'lucide-react';
import { useDocStore } from '../store/useDocStore';

export function Toolbar({ blocked, onText, onCrop, onRemove, onBlank }: {
  blocked: boolean; onText: () => void; onCrop: () => void; onRemove: () => void; onBlank: () => void;
}) {
  const { pages, past, future, rotate, clearCrop, undo, redo } = useDocStore();
  const disabled = blocked || !pages.length;
  return <div className="toolbar" role="toolbar" aria-label="页面编辑工具">
    <div className="tool-group">
      <button disabled={disabled || !past.length} onClick={undo} title="撤销 (Ctrl+Z)"><Undo2 />撤销</button>
      <button disabled={disabled || !future.length} onClick={redo} title="重做 (Ctrl+Shift+Z)"><Redo2 />重做</button>
    </div>
    <div className="tool-group">
      <button disabled={disabled} onClick={() => rotate(-90)} title="左转 90° (Shift+R)"><RotateCcw />左转</button>
      <button disabled={disabled} onClick={() => rotate(90)} title="右转 90° (R)"><RotateCw />右转</button>
      <button disabled={disabled} onClick={() => rotate(180)} title="旋转 180°"><FlipHorizontal2 />180°</button>
    </div>
    <div className="tool-group">
      <button disabled={disabled} onClick={onText} title="替换页面上的文字"><Type />编辑文字</button>
      <button disabled={disabled} onClick={onCrop} title="裁剪页面"><Crop />裁剪</button>
      <button disabled={disabled || !pages.some((page) => page.crop)} onClick={clearCrop} title="清除选中页的裁剪"><ScanLine />清除裁剪</button>
    </div>
    <div className="tool-group">
      <button disabled={disabled} onClick={onBlank} title="插入空白页"><FilePlus2 />空白页</button>
      <button className="delete-tool" disabled={disabled} onClick={onRemove} title="删除页面 (Delete)"><Trash2 />删除</button>
    </div>
  </div>;
}
