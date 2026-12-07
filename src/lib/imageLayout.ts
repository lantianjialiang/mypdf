import type { Rotation } from '../types';

export type PageSizeKey = 'a4' | 'letter' | 'a3' | 'original' | 'custom';
export type PageOrientation = 'auto' | 'portrait' | 'landscape';
export type FitMode = 'contain' | 'cover' | 'actual';
export type FitChoice = FitMode | 'default';

export interface PageOptions {
  pageSize: PageSizeKey;
  /** 自定义页面宽高，单位毫米。 */
  customWidth: number;
  customHeight: number;
  orientation: PageOrientation;
  /** 页边距，单位毫米。 */
  margin: number;
  /** 未单独设置时的默认适应方式。 */
  fit: FitMode;
}

export interface ImageLayoutInput {
  /** 图片原始像素宽高。 */
  width: number;
  height: number;
  rotation: Rotation;
  /** 缩放百分比，100 为按适应方式计算出的尺寸。 */
  scale: number;
  fit?: FitChoice;
}

export interface ImagePlacement {
  pageWidth: number;
  pageHeight: number;
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  clip: boolean;
}

export const MM_TO_PT = 72 / 25.4;
/** 按 96 DPI 把像素换算为 PDF 点，原始尺寸页面使用。 */
export const PX_TO_PT = 72 / 96;

const PRESETS: Record<Exclude<PageSizeKey, 'original' | 'custom'>, [number, number]> = {
  a4: [210, 297],
  letter: [215.9, 279.4],
  a3: [297, 420],
};

export function rotatedSize(width: number, height: number, rotation: Rotation) {
  return rotation % 180 ? { width: height, height: width } : { width, height };
}

function positive(value: number, fallback: number) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function marginPoints(options: PageOptions) {
  return Math.max(0, positive(options.margin, 0)) * MM_TO_PT;
}

export function pageSizeFor(input: ImageLayoutInput, options: PageOptions) {
  const image = rotatedSize(positive(input.width, 1), positive(input.height, 1), input.rotation);
  const margin = marginPoints(options);
  if (options.pageSize === 'original') {
    return { width: image.width * PX_TO_PT + margin * 2, height: image.height * PX_TO_PT + margin * 2 };
  }
  const base = options.pageSize === 'custom'
    ? [positive(options.customWidth, 210), positive(options.customHeight, 297)]
    : PRESETS[options.pageSize];
  const landscape = options.orientation === 'landscape'
    || (options.orientation === 'auto' && image.width > image.height);
  const long = Math.max(base[0], base[1]) * MM_TO_PT;
  const short = Math.min(base[0], base[1]) * MM_TO_PT;
  return landscape ? { width: long, height: short } : { width: short, height: long };
}

export function layoutImage(input: ImageLayoutInput, options: PageOptions): ImagePlacement {
  const page = pageSizeFor(input, options);
  const margin = marginPoints(options);
  const contentX = margin;
  const contentY = margin;
  const contentWidth = Math.max(1, page.width - margin * 2);
  const contentHeight = Math.max(1, page.height - margin * 2);
  const image = rotatedSize(positive(input.width, 1), positive(input.height, 1), input.rotation);
  const fit = input.fit && input.fit !== 'default' ? input.fit : options.fit;
  const naturalWidth = image.width * PX_TO_PT;
  const naturalHeight = image.height * PX_TO_PT;
  const base = fit === 'actual' ? 1
    : fit === 'cover' ? Math.max(contentWidth / naturalWidth, contentHeight / naturalHeight)
      : Math.min(contentWidth / naturalWidth, contentHeight / naturalHeight);
  const scale = Math.min(400, Math.max(1, positive(input.scale, 100))) / 100;
  const width = naturalWidth * base * scale;
  const height = naturalHeight * base * scale;
  return {
    pageWidth: page.width, pageHeight: page.height,
    contentX, contentY, contentWidth, contentHeight,
    x: contentX + (contentWidth - width) / 2,
    y: contentY + (contentHeight - height) / 2,
    width, height,
    clip: fit === 'cover',
  };
}
