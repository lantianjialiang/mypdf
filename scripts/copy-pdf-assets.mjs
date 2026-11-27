import { cp, mkdir } from 'node:fs/promises';
import { URL } from 'node:url';

const target = new URL('../public/pdfjs/', import.meta.url);
await mkdir(target, { recursive: true });
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(new URL('../node_modules/pdfjs-dist/' + name + '/', import.meta.url),
    new URL(name + '/', target), { recursive: true });
}
