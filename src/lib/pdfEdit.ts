import { degrees, PDFDocument } from 'pdf-lib';
import type { PageState, SourceFile } from '../types';
import { normalizeRotation } from './cropMath';

export async function exportPdf(
  sources: SourceFile[], pages: PageState[], onProgress?: (fraction: number) => void,
): Promise<Uint8Array> {
  const output = await PDFDocument.create();
  const inputs = new Map<string, PDFDocument>();
  const active = pages.filter((page) => !page.deleted);
  if (!active.length) throw new Error('至少需要导出一页。');
  // Copy each source as a batch so shared resources are copied only once.
  const groups = new Map<string, PageState[]>();
  for (const page of active) {
    if (page.blank) continue;
    const group = groups.get(page.sourceId) ?? [];
    group.push(page);
    groups.set(page.sourceId, group);
  }
  const copies = new Map<string, Awaited<ReturnType<PDFDocument['copyPages']>>[number]>();
  const native = new Map<string, Map<string, number>>();
  for (const [id, group] of groups) {
    const source = sources.find((file) => file.id === id);
    if (!source) throw new Error('找不到页面的源文件。');
    let input = inputs.get(id);
    if (!input) {
      let bytes = source.bytes;
      if (group.some((page) => page.textPatches?.length)) {
        try {
          const { applyPdfTextEdits } = await import('./pdfTextRemoval');
          const edits = await applyPdfTextEdits(bytes, group);
          bytes = edits.bytes;
          edits.native.forEach((patches, pageId) => native.set(pageId, patches));
        } catch (error) {
          console.warn('Using visual text replacements for export', error);
        }
      }
      input = await PDFDocument.load(bytes, { updateMetadata: false });
      inputs.set(id, input);
    }
    const copied = await output.copyPages(input, group.map((page) => page.sourceIndex));
    group.forEach((page, index) => copies.set(page.id, copied[index]));
  }
  for (const [index, state] of active.entries()) {
    const blank = state.blank;
    const copied = copies.get(state.id);
    if (!blank && !copied) throw new Error('无法复制页面。');
    const page = blank ? output.addPage([blank.width, blank.height]) : output.addPage(copied!);
    page.setRotation(degrees(normalizeRotation(page.getRotation().angle + state.rotation)));
    if (state.crop) {
      const { x, y, width, height } = state.crop;
      page.setMediaBox(x, y, width, height);
      page.setCropBox(x, y, width, height);
    }
    for (const patch of state.textPatches ?? []) {
      if (native.get(state.id)?.has(patch.id)) continue;
      const image = await output.embedPng(patch.image);
      page.drawImage(image, patch.previewRect ?? patch.rect);
    }
    if (index % 10 === 0) onProgress?.(0.15 + (index / active.length) * 0.7);
  }
  onProgress?.(0.9);
  return output.save();
}
