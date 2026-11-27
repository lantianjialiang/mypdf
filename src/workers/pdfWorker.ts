import { zipSync } from 'fflate';
import { exportPdf } from '../lib/pdfEdit';
import type { PageState, SourceFile } from '../types';

export interface ExportRequest { sources: SourceFile[]; groups: PageState[][]; names: string[] }
export type ExportResponse =
  | { progress: number }
  | { error: string }
  | { bytes: Uint8Array<ArrayBuffer> };

self.onmessage = async ({ data }: MessageEvent<ExportRequest>) => {
  try {
    const parts: Record<string, Uint8Array> = {};
    let bytes: Uint8Array = new Uint8Array();
    for (const [index, pages] of data.groups.entries()) {
      bytes = await exportPdf(data.sources, pages, (progress) => {
        self.postMessage({ progress: (index + progress) / data.groups.length } satisfies ExportResponse);
      });
      parts[data.names[index]] = bytes;
    }
    if (data.groups.length > 1) bytes = zipSync(parts, { level: 0 });
    const result = bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : new Uint8Array(bytes);
    self.postMessage({ bytes: result } satisfies ExportResponse, { transfer: [result.buffer] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'PDF 导出失败。' } satisfies ExportResponse);
  }
};
