import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { PageState, TextPatch } from '../types';
import { withPdfiumDocument } from './pdfium';
const normalize = (text: string) => text.normalize('NFC').replace(/\s+/g, '');

function editPage(engine: WrappedPdfiumModule, page: number, patches: TextPatch[]) {
  const { pdfium } = engine;
  const textPage = engine.FPDFText_LoadPage(page);
  if (!textPage) return { changed: false, native: new Map<string, number>() };
  const { malloc, free } = pdfium.wasmExports;
  const box = malloc(16);
  const chosen = new Set<number>();
  const native = new Map<string, number>();
  let changed = false;
  const verification = new Map<number, TextPatch>();
  try {
    const candidates: { handle: number; text: string; l: number; b: number; r: number; t: number }[] = [];
    for (let index = 0; index < engine.FPDFPage_CountObjects(page); index++) {
      const handle = engine.FPDFPage_GetObject(page, index);
      if (engine.FPDFPageObj_GetType(handle) !== 1 ||
          !engine.FPDFPageObj_GetBounds(handle, box, box + 4, box + 8, box + 12)) continue;
      const length = engine.FPDFTextObj_GetText(handle, textPage, 0, 0);
      if (length < 4) continue;
      const textPointer = malloc(length);
      try {
        engine.FPDFTextObj_GetText(handle, textPage, textPointer, length);
        const text = normalize(pdfium.UTF16ToString(textPointer));
        const [l, b, r, t] = [0, 4, 8, 12].map((offset) => Number(pdfium.getValue(box + offset, 'float')));
        if (text) candidates.push({ handle, text, l, b, r, t });
      } finally {
        free(textPointer);
      }
    }
    for (const patch of patches) {
      const { original, rect } = patch;
      const tolerance = Math.min(2, rect.height * .10);
      const matches = candidates.filter(({ l, b, r, t }) =>
        l >= rect.x - tolerance && r <= rect.x + rect.width + tolerance
        && b >= rect.y - tolerance && t <= rect.y + rect.height + tolerance);
      if (matches.map((item) => item.text).join('') === normalize(original)) {
        if (patch.native && matches.length === 1 && patch.text.trim()) {
          const handle = matches[0].handle;
          const length = (patch.text.length + 1) * 2;
          const pointer = malloc(length);
          try {
            pdfium.stringToUTF16(patch.text, pointer, length);
            if (!engine.FPDFText_SetText(handle, pointer)) throw new Error('原字体无法编码替换文字。');
          } finally { free(pointer); }
          verification.set(handle, patch);
          changed = true;
        } else if (!patch.native) matches.forEach(({ handle }) => chosen.add(handle));
      }
    }
  } finally {
    free(box);
    engine.FPDFText_ClosePage(textPage);
  }
  for (const handle of chosen) {
    if (engine.FPDFPage_RemoveObject(page, handle)) {
      engine.FPDFPageObj_Destroy(handle);
      changed = true;
    }
  }
  if (changed && !engine.FPDFPage_GenerateContent(page)) throw new Error('无法保存修改后的文字。');
  if (verification.size) {
    const updated = engine.FPDFText_LoadPage(page);
    if (!updated) throw new Error('无法验证原字体。');
    try {
      for (const [handle, patch] of verification) {
        const length = engine.FPDFTextObj_GetText(handle, updated, 0, 0);
        const buffer = malloc(Math.max(16, length));
        try {
          if (length < 4 || !engine.FPDFTextObj_GetText(handle, updated, buffer, length)
            || normalize(pdfium.UTF16ToString(buffer)) !== normalize(patch.text)
            || !engine.FPDFPageObj_GetBounds(handle, buffer, buffer + 4, buffer + 8, buffer + 12)
            || Number(pdfium.getValue(buffer + 8, 'float')) > (patch.rightLimit ?? patch.rect.x + patch.rect.width) + 0.5) {
            throw new Error('替换内容超出原文字框或原字体缺字。');
          }
          native.set(patch.id, Number(pdfium.getValue(buffer + 8, 'float')));
        } finally { free(buffer); }
      }
    } finally { engine.FPDFText_ClosePage(updated); }
  }
  return { changed, native };
}

export async function applyPdfTextEdits(bytes: Uint8Array, pages: PageState[]) {
  return withPdfiumDocument(bytes, (engine, doc) => {
    const { pdfium } = engine;
    const { malloc, free } = pdfium.wasmExports;
    let changed = false;
    const native = new Map<string, Map<string, number>>();
    for (const entry of pages) {
      if (!entry.textPatches?.length) continue;
      const page = engine.FPDF_LoadPage(doc, entry.sourceIndex);
      if (!page) continue;
      try {
        const edits = editPage(engine, page, entry.textPatches);
        changed = edits.changed || changed;
        native.set(entry.id, edits.native);
      } finally {
        engine.FPDF_ClosePage(page);
      }
    }
    if (!changed) return { bytes, native };
    const writer = engine.PDFiumExt_OpenFileWriter();
    if (!writer) throw new Error('无法创建文字导出文件。');
    try {
      if (!engine.PDFiumExt_SaveAsCopy(doc, writer)) throw new Error('无法导出修改后的文字。');
      const length = engine.PDFiumExt_GetFileWriterSize(writer);
      const buffer = malloc(length);
      if (!buffer) throw new Error('内存不足，无法保存文字修改。');
      try {
        if (engine.PDFiumExt_GetFileWriterData(writer, buffer, length) !== length) {
          throw new Error('无法读取修改后的 PDF。');
        }
        return { bytes: pdfium.HEAPU8.slice(buffer, buffer + length), native };
      } finally {
        free(buffer);
      }
    } finally {
      engine.PDFiumExt_CloseFileWriter(writer);
    }
  });
}
