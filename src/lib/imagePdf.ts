import { clip, endPath, PDFDocument, popGraphicsState, pushGraphicsState, rectangle } from 'pdf-lib';
import type { FitChoice, PageOptions } from './imageLayout';
import { layoutImage } from './imageLayout';
import type { Rotation } from '../types';

export type ImageMime = 'image/jpeg' | 'image/png';

export interface ImageSource {
  name: string;
  /** 归一化后的图片数据，可直接嵌入 PDF。 */
  bytes: Uint8Array;
  mime: ImageMime;
  /** 归一化后的像素宽高（未旋转）。 */
  width: number;
  height: number;
}

export interface ImageEntry extends ImageSource {
  id: string;
  preview: string;
  rotation: Rotation;
  scale: number;
  fit: FitChoice;
}

const MAX_SIDE = 8192;
const JPEG_QUALITY = 0.92;

export function isSupportedImage(file: File) {
  return /^image\/(jpeg|jpg|png|webp|gif|bmp|avif)$/i.test(file.type)
    || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name);
}

async function decode(file: File): Promise<{ image: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // 退回 HTMLImageElement，兼容个别浏览器不支持的格式。
    }
  }
  const url = URL.createObjectURL(file);
  const element = new Image();
  element.src = url;
  try {
    await element.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('无法解码此图片。');
  }
  return { image: element, width: element.naturalWidth, height: element.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

function hasTransparency(image: CanvasImageSource, width: number, height: number) {
  const side = 96;
  const probe = document.createElement('canvas');
  probe.width = Math.max(1, Math.min(side, width));
  probe.height = Math.max(1, Math.min(side, height));
  const context = probe.getContext('2d', { willReadFrequently: true });
  if (!context) return false;
  context.drawImage(image, 0, 0, probe.width, probe.height);
  const data = context.getImageData(0, 0, probe.width, probe.height).data;
  for (let index = 3; index < data.length; index += 4) if (data[index] < 250) return true;
  return false;
}

/** 把任意浏览器可解码的图片统一转成 JPEG 或 PNG，并按需旋转。 */
export async function normalizeImage(file: File, rotation: Rotation = 0): Promise<ImageSource> {
  const decoded = await decode(file);
  try {
    const limit = Math.min(1, MAX_SIDE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * limit));
    const height = Math.max(1, Math.round(decoded.height * limit));
    const rotated = rotation % 180;
    const canvas = document.createElement('canvas');
    canvas.width = rotated ? height : width;
    canvas.height = rotated ? width : height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建画布。');
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(decoded.image, -width / 2, -height / 2, width, height);
    const mime: ImageMime = hasTransparency(decoded.image, width, height) ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, JPEG_QUALITY));
    if (!blob) throw new Error('无法编码此图片。');
    return { name: file.name, bytes: new Uint8Array(await blob.arrayBuffer()), mime, width, height };
  } finally {
    decoded.release();
  }
}

export async function readImageFile(file: File): Promise<ImageEntry> {
  if (!isSupportedImage(file)) throw new Error('仅支持 JPG、PNG、WebP、GIF、BMP 或 AVIF 图片。');
  const source = await normalizeImage(file);
  return { ...source, id: crypto.randomUUID(), preview: URL.createObjectURL(file), rotation: 0, scale: 100, fit: 'default' };
}

export function releaseImage(entry: ImageEntry) {
  URL.revokeObjectURL(entry.preview);
}

/** 按当前顺序与设置把图片合成为一份 PDF。 */
export async function buildImagesPdf(
  entries: ImageEntry[], options: PageOptions, onProgress?: (fraction: number) => void,
): Promise<Uint8Array> {
  if (!entries.length) throw new Error('请至少添加一张图片。');
  const output = await PDFDocument.create();
  for (const [index, entry] of entries.entries()) {
    const source = entry.rotation
      ? await normalizeImage(new File([entry.bytes], entry.name, { type: entry.mime }), entry.rotation)
      : entry;
    const embedded = source.mime === 'image/png' ? await output.embedPng(source.bytes) : await output.embedJpg(source.bytes);
    const place = layoutImage({ width: source.width, height: source.height, rotation: 0, scale: entry.scale, fit: entry.fit }, options);
    const page = output.addPage([place.pageWidth, place.pageHeight]);
    if (place.clip) {
      page.pushOperators(pushGraphicsState(), rectangle(place.contentX, place.contentY, place.contentWidth, place.contentHeight),
        clip(), endPath());
    }
    page.drawImage(embedded, { x: place.x, y: place.y, width: place.width, height: place.height });
    if (place.clip) page.pushOperators(popGraphicsState());
    onProgress?.((index + 1) / entries.length);
  }
  return output.save();
}
