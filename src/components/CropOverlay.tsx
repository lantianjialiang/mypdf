import { useRef, type PointerEvent } from 'react';
import type { Rect } from '../types';

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
type Point = { x: number; y: number };

export function CropOverlay({ width, height, rect, ratio, onChange }: {
  width: number; height: number; rect: Rect; ratio: number; onChange: (rect: Rect) => void;
}) {
  const gesture = useRef<{ start: Point; mode: string; rect: Rect } | null>(null);
  const box = { x: rect.x * width, y: rect.y * height, width: rect.width * width, height: rect.height * height };
  function locate(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: clamp(event.clientX - bounds.left, 0, width), y: clamp(event.clientY - bounds.top, 0, height) };
  }
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || gesture.current) return;
    const mode = (event.target as HTMLElement).dataset.mode ?? 'draw';
    gesture.current = { start: locate(event), mode, rect: box };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    if (!gesture.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { start, mode, rect } = gesture.current;
    const point = locate(event);
    let next: Rect;
    if (mode === 'move') {
      next = { ...rect, x: clamp(rect.x + point.x - start.x, 0, width - rect.width),
        y: clamp(rect.y + point.y - start.y, 0, height - rect.height) };
    } else {
      const drawing = mode === 'draw';
      const horizontal = drawing || /[ew]/.test(mode);
      const vertical = drawing || /[ns]/.test(mode);
      const anchorX = drawing ? start.x : mode.includes('w') ? rect.x + rect.width : rect.x;
      const anchorY = drawing ? start.y : mode.includes('n') ? rect.y + rect.height : rect.y;
      const signX = drawing ? Math.sign(point.x - anchorX) || 1 : mode.includes('w') ? -1 : 1;
      const signY = drawing ? Math.sign(point.y - anchorY) || 1 : mode.includes('n') ? -1 : 1;
      let w = horizontal ? Math.max(0, (point.x - anchorX) * signX) : rect.width;
      let h = vertical ? Math.max(0, (point.y - anchorY) * signY) : rect.height;
      if (ratio) {
        const maxW = signX < 0 ? anchorX : width - anchorX;
        const maxH = signY < 0 ? anchorY : height - anchorY;
        w = Math.min(horizontal && vertical ? Math.min(w, h * ratio) : horizontal ? w : h * ratio, maxW, maxH * ratio);
        h = w / ratio;
      }
      if (w < 4 || h < 4) return;
      next = { x: anchorX - (signX < 0 ? w : 0), y: anchorY - (signY < 0 ? h : 0), width: w, height: h };
    }
    onChange({ x: next.x / width, y: next.y / height, width: next.width / width, height: next.height / height });
  }
  return <div className="crop-overlay" onPointerDown={start} onPointerMove={move}
    onLostPointerCapture={() => { gesture.current = null; }}>
    <div className="crop-box" data-mode="move" style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
      {handles.map((handle) => <span key={handle} className={'crop-handle handle-' + handle} data-mode={handle} />)}
    </div>
  </div>;
}
