import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';

let runtime: Promise<WrappedPdfiumModule> | undefined;
const FPDF_ERR_PASSWORD = 4;
const FPDF_ERR_SECURITY = 5;
const FPDF_NO_INCREMENTAL = 1 << 1;
const FPDF_REMOVE_SECURITY = 1 << 2;

async function loadRuntime() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('无法加载本地备用 PDF 引擎。');
  const engine = await init({ wasmBinary: await response.arrayBuffer() });
  engine.PDFiumExt_Init();
  return engine;
}

export async function withPdfiumDocument<T>(
  bytes: Uint8Array, run: (engine: WrappedPdfiumModule, doc: number) => T, password = '',
) {
  runtime ??= loadRuntime().catch((error: unknown) => { runtime = undefined; throw error; });
  const engine = await runtime;
  const { pdfium } = engine;
  const { malloc, free } = pdfium.wasmExports;
  const input = malloc(bytes.length);
  if (!input) throw new Error('内存不足，无法打开 PDF。');
  let doc = 0;
  try {
    pdfium.HEAPU8.set(bytes, input);
    doc = engine.FPDF_LoadMemDocument(input, bytes.length, password);
    if (!doc) {
      const reason = engine.FPDF_GetLastError();
      if (reason === FPDF_ERR_PASSWORD) throw new Error(password ? 'PDF 密码不正确。' : '请输入此 PDF 的密码。');
      if (reason === FPDF_ERR_SECURITY) throw new Error('此 PDF 使用了不支持的加密方式。');
      throw new Error('无法打开此 PDF，文件可能已损坏。');
    }
    return run(engine, doc);
  } finally {
    if (doc) engine.FPDF_CloseDocument(doc);
    free(input);
  }
}

export function savePdfiumCopy(engine: WrappedPdfiumModule, doc: number, flags = 0) {
  const writer = engine.PDFiumExt_OpenFileWriter();
  if (!writer) throw new Error('无法创建 PDF 输出文件。');
  try {
    if (!engine.FPDF_SaveAsCopy(doc, writer, flags)) throw new Error('无法保存 PDF。');
    const length = engine.PDFiumExt_GetFileWriterSize(writer);
    if (!length) throw new Error('生成的 PDF 为空。');
    const { pdfium } = engine;
    const { malloc, free } = pdfium.wasmExports;
    const buffer = malloc(length);
    if (!buffer) throw new Error('内存不足，无法保存 PDF。');
    try {
      if (engine.PDFiumExt_GetFileWriterData(writer, buffer, length) !== length) {
        throw new Error('无法读取生成的 PDF。');
      }
      return pdfium.HEAPU8.slice(buffer, buffer + length);
    } finally {
      free(buffer);
    }
  } finally {
    engine.PDFiumExt_CloseFileWriter(writer);
  }
}

export async function removePdfPassword(bytes: Uint8Array, password: string) {
  if (password.includes('\0')) throw new Error('PDF 密码中包含不支持的字符。');
  return withPdfiumDocument(bytes, (engine, doc) => {
    if (engine.FPDF_GetSecurityHandlerRevision(doc) === -1) throw new Error('此 PDF 未加密，可以直接打开。');
    return savePdfiumCopy(engine, doc, FPDF_NO_INCREMENTAL | FPDF_REMOVE_SECURITY);
  }, password);
}

export async function renderWithPdfium(
  bytes: Uint8Array, pageIndex: number, context: CanvasRenderingContext2D, size: {
    x: number; y: number; width: number; height: number; turns: number;
  }, isCanceled: () => boolean,
) {
  await withPdfiumDocument(bytes, (engine, doc) => {
    if (isCanceled()) return;
    const { width, height } = context.canvas;
    const page = engine.FPDF_LoadPage(doc, pageIndex);
    if (!page) throw new Error('备用引擎无法打开此页面。');
    const bitmap = engine.FPDFBitmap_Create(width, height, 1);
    try {
      if (!bitmap) throw new Error('无法创建备用预览画布。');
      engine.FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
      // FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER makes the bitmap RGBA.
      engine.FPDF_RenderPageBitmap(bitmap, page, Math.round(size.x), Math.round(size.y),
        Math.max(1, Math.round(size.width)), Math.max(1, Math.round(size.height)), size.turns, 0x11);
      const start = engine.FPDFBitmap_GetBuffer(bitmap);
      const stride = engine.FPDFBitmap_GetStride(bitmap);
      const image = context.createImageData(width, height);
      for (let y = 0; y < height; y++) {
        image.data.set(engine.pdfium.HEAPU8.subarray(start + y * stride, start + y * stride + width * 4), y * width * 4);
      }
      context.putImageData(image, 0, 0);
    } finally {
      if (bitmap) engine.FPDFBitmap_Destroy(bitmap);
      engine.FPDF_ClosePage(page);
    }
  });
}
