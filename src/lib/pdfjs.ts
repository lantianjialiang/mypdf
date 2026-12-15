import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PageState, Rect, SourceFile } from '../types';
import { normalizeRotation, pdfRectToScreenRect } from './cropMath';

const directory = new URL('./pdfjs/', window.location.href).href;
const documents = new Map<string, { document: PDFDocumentProxy; bytes: Uint8Array }>();

export async function openPdf(file: File): Promise<{ source: SourceFile; pages: PageState[] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    throw new Error('请选择有效的 PDF 文件。');
  }
  const id = crypto.randomUUID();
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({
    data: bytes.slice(),
    cMapUrl: directory + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: directory + 'standard_fonts/',
    wasmUrl: directory + 'wasm/',
    iccUrl: directory + 'iccs/',
    // Keep image decoding on PDF.js's portable path across browser runtimes.
    isImageDecoderSupported: false,
    isOffscreenCanvasSupported: false,
    isEvalSupported: false,
    enableXfa: false,
  });
  try {
    const document = await task.promise;
    if (await document.getPermissions() !== null) throw new Error('PasswordException');
    const pages: PageState[] = [];
    for (let index = 0; index < document.numPages; index++) {
      const page = await document.getPage(index + 1);
      const [x, y, right, top] = page.view;
      pages.push({
        id: crypto.randomUUID(), sourceId: id, sourceIndex: index, rotation: 0,
        originalRotation: normalizeRotation(page.rotate), crop: null, deleted: false,
        box: { x, y, width: right - x, height: top - y },
      });
    }
    if (!pages.length) throw new Error('PDF 没有可编辑的页面。');
    documents.set(id, { document, bytes });
    return { source: { id, name: file.name, bytes }, pages };
  } catch (error) {
    await task.destroy().catch(() => undefined);
    if (error instanceof Error && (error.name === 'PasswordException' || error.message === 'PasswordException')) {
      throw new Error('此 PDF 已加密。请先使用「移除 PDF 密码」，再打开下载的文件。');
    }
    throw new Error('无法读取此 PDF，文件可能已损坏。');
  }
}

export function releasePdf(id: string) {
  void documents.get(id)?.document.destroy().catch(() => undefined);
  documents.delete(id);
}

export interface EditableText { id: string; text: string; rect: Rect; baseline: number; rightLimit: number; family: string; weight: string; italic: string }

export async function getEditableText(page: PageState): Promise<EditableText[]> {
  const document = documents.get(page.sourceId)?.document;
  if (!document || page.blank) return [];
  const pdfPage = await document.getPage(page.sourceIndex + 1);
  const content = await pdfPage.getTextContent();
  await pdfPage.getOperatorList().catch(() => undefined);
  const blocks = content.items.flatMap((item, index) => {
    if (!('str' in item) || !item.str.trim() || !item.width || content.styles[item.fontName]?.vertical) return [];
    const [a, b, , , x, y] = item.transform;
    if (a <= 0 || Math.abs(b / a) > .02) return [];
    const em = Math.max(item.height, Math.hypot(item.transform[2], item.transform[3]), 1);
    const baseline = em * .3;
    const rect = { x: x - em * .025, y: y - baseline, width: item.width + em * .05, height: em * 1.19 };
    const visible = page.crop ?? page.box;
    if (rect.x + rect.width <= visible.x || rect.x >= visible.x + visible.width
      || rect.y + rect.height <= visible.y || rect.y >= visible.y + visible.height) return [];
    const font = pdfPage.commonObjs.has(item.fontName) ? pdfPage.commonObjs.get(item.fontName) as { name?: string; bold?: boolean; italic?: boolean } : undefined;
    const name = font?.name?.replace(/^[A-Z]{6}\+/, '') ?? '';
    const fallback = content.styles[item.fontName]?.fontFamily ?? 'sans-serif';
    const family = name ? JSON.stringify(name) + ', ' + fallback : fallback;
    return [{ id: String(index), text: item.str, rect, baseline, rightLimit: visible.x + visible.width, family,
      weight: font?.bold || /bold|black|heavy/i.test(name) ? '700' : '400',
      italic: font?.italic || /italic|oblique/i.test(name) ? 'italic' : 'normal' }];
  });
  return blocks.map((block) => {
    const edge = block.rect.x + block.rect.width;
    const limit = blocks.reduce((right, other) => {
      if (other.rect.x < edge - 1 || other.id === block.id || other.rect.y >= block.rect.y + block.rect.height * .65
        || other.rect.y + other.rect.height * .65 <= block.rect.y) return right;
      return Math.min(right, other.rect.x - 1);
    }, block.rightLimit);
    const rightLimit = Math.max(edge, limit);
    return { ...block, rightLimit };
  });
}

export async function previewNativeText(page: PageState, patch: NonNullable<PageState['textPatches']>[number], canvas: HTMLCanvasElement) {
  const bytes = documents.get(page.sourceId)?.bytes;
  const context = canvas.getContext('2d');
  if (!bytes || !context) return null;
  try {
    const [{ applyPdfTextEdits }, { renderWithPdfium }] = await Promise.all([import('./pdfTextRemoval'), import('./pdfium')]);
    const result = await applyPdfTextEdits(bytes, [{ ...page, textPatches: [{ ...patch, native: true }] }]);
    const right = result.native.get(page.id)?.get(patch.id);
    if (right === undefined) return null;
    const rect = { ...patch.rect, width: Math.max(patch.rect.width, right - patch.rect.x + .6) };
    const density = Math.min(canvas.width / patch.rect.width, 3072 / rect.width);
    canvas.width = Math.ceil(rect.width * density);
    canvas.height = Math.ceil(rect.height * density);
    const { x, y } = pdfRectToScreenRect(rect, page.box, 0, density);
    await renderWithPdfium(result.bytes, page.sourceIndex, context, {
      x: -x, y: -y, width: page.box.width * density, height: page.box.height * density,
      turns: (360 - page.originalRotation) % 360 / 90,
    }, () => false);
    return rect;
  } catch {
    return null;
  }
}

export function pageDimensions(page: PageState, full = false) {
  const box = full ? page.box : page.crop ?? page.box;
  const rotation = normalizeRotation(page.originalRotation + page.rotation);
  return rotation % 180 ? { width: box.height, height: box.width } : { width: box.width, height: box.height };
}

export function renderPageToCanvas(page: PageState, canvas: HTMLCanvasElement, width: number, full: boolean, mode: 'normal' | 'conservative' | 'pdfium' = 'normal') {
  let canceled = false;
  let cancelRender: (() => void) | undefined;
  const dimensions = pageDimensions(page, full);
  const height = width * dimensions.height / dimensions.width;
  const dpr = Math.min(mode !== 'normal' ? 0.75 : window.devicePixelRatio || 1, 3,
    4096 / Math.max(width, height), Math.sqrt(8_000_000 / (width * height)));
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));

  const promise = (async () => {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建预览画布。');
    if (page.blank) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const source = documents.get(page.sourceId);
    if (!source) throw new Error('找不到页面的源文件。');
    const rotation = normalizeRotation(page.originalRotation + page.rotation);
    const scale = width * dpr / dimensions.width;
    const original = pageDimensions(page, true);
    const crop = !full && page.crop ? pdfRectToScreenRect(page.crop, page.box, rotation, scale) : null;
    if (mode === 'pdfium') {
      const { renderWithPdfium } = await import('./pdfium');
      if (canceled) return;
      await renderWithPdfium(source.bytes, page.sourceIndex, context, {
        x: -(crop?.x ?? 0), y: -(crop?.y ?? 0), width: original.width * scale,
        height: original.height * scale, turns: page.rotation / 90,
      }, () => canceled);
    } else {
      const pdfPage = await source.document.getPage(page.sourceIndex + 1);
      if (canceled) return;
      const unscaled = pdfPage.getViewport({ scale: 1, rotation });
      // PDF.js folds UserUnit into its viewport dimensions.
      const viewport = pdfPage.getViewport({ scale: scale * original.width / unscaled.width, rotation });
      const render = pdfPage.render({
        canvas, canvasContext: context, viewport,
        transform: crop ? [1, 0, 0, 1, -crop.x, -crop.y] : undefined,
      });
      cancelRender = () => render.cancel();
      try {
        await render.promise;
      } catch (error) {
        if (canceled) return;
        throw error;
      }
    }
    if (canceled) return;
    const box = full ? page.box : page.crop ?? page.box;
    for (const patch of page.textPatches ?? []) {
      const image = new Image();
      image.src = patch.image;
      await image.decode();
      if (canceled) return;
      const patchBox = patch.previewRect ?? patch.rect;
      const rect = pdfRectToScreenRect(patchBox, box, rotation, scale);
      context.save();
      context.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
      context.rotate(rotation * Math.PI / 180);
      const w = patchBox.width * scale;
      const h = patchBox.height * scale;
      context.drawImage(image, -w / 2, -h / 2, w, h);
      context.restore();
    }
  })();
  return { promise, cancel: () => { canceled = true; cancelRender?.(); } };
}
