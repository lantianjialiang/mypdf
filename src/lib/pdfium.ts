import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';

let runtime: Promise<WrappedPdfiumModule> | undefined;
async function loadRuntime() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('无法加载本地备用 PDF 引擎。');
  const engine = await init({ wasmBinary: await response.arrayBuffer() });
  engine.PDFiumExt_Init();
  return engine;
}

export async function withPdfiumDocument<T>(bytes: Uint8Array, run: (engine: WrappedPdfiumModule, doc: number) => T) {
  runtime ??= loadRuntime().catch((error: unknown) => { runtime = undefined; throw error; });
  const engine = await runtime;
  const { pdfium } = engine;
  const { malloc, free } = pdfium.wasmExports;
  const input = malloc(bytes.length);
  if (!input) throw new Error('内存不足，无法打开 PDF。');
  let doc = 0;
  try {
    pdfium.HEAPU8.set(bytes, input);
    doc = engine.FPDF_LoadMemDocument(input, bytes.length, '');
    if (!doc) throw new Error('备用引擎无法打开此 PDF。');
    return run(engine, doc);
  } finally {
    if (doc) engine.FPDF_CloseDocument(doc);
    free(input);
  }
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
