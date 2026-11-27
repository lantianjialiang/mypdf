import type { Rect, Rotation } from '../types';

export function normalizeRotation(angle: number): Rotation {
  return ((angle % 360 + 360) % 360) as Rotation;
}

export function screenRectToPdfRect(rect: Rect, box: Rect, rotation: Rotation, scale = 1): Rect {
  const x = rect.x / scale;
  const y = rect.y / scale;
  const w = rect.width / scale;
  const h = rect.height / scale;
  switch (rotation) {
    case 90: return { x: box.x + y, y: box.y + x, width: h, height: w };
    case 180: return { x: box.x + box.width - x - w, y: box.y + y, width: w, height: h };
    case 270: return { x: box.x + box.width - y - h, y: box.y + box.height - x - w, width: h, height: w };
    default: return { x: box.x + x, y: box.y + box.height - y - h, width: w, height: h };
  }
}

export function pdfRectToScreenRect(rect: Rect, box: Rect, rotation: Rotation, scale = 1): Rect {
  const x = rect.x - box.x;
  const y = rect.y - box.y;
  const w = rect.width;
  const h = rect.height;
  let result: Rect;
  switch (rotation) {
    case 90: result = { x: y, y: x, width: h, height: w }; break;
    case 180: result = { x: box.width - x - w, y, width: w, height: h }; break;
    case 270: result = { x: box.height - y - h, y: box.width - x - w, width: h, height: w }; break;
    default: result = { x, y: box.height - y - h, width: w, height: h };
  }
  return { x: result.x * scale, y: result.y * scale, width: result.width * scale, height: result.height * scale };
}

export function cropProportionally(rect: Rect, from: Rect, to: Rect): Rect {
  return {
    x: to.x + ((rect.x - from.x) / from.width) * to.width,
    y: to.y + ((rect.y - from.y) / from.height) * to.height,
    width: (rect.width / from.width) * to.width,
    height: (rect.height / from.height) * to.height,
  };
}
