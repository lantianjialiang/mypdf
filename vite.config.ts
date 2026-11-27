import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  optimizeDeps: { include: ['react', 'react/jsx-runtime', 'react-dom/client', 'pdfjs-dist', 'pdf-lib', 'fflate', '@embedpdf/pdfium'] },
  server: { hmr: false, watch: { ignored: ['**/dist/**', '**/test-results/**'] } },
  worker: { format: 'es' },
  esbuild: { jsx: 'automatic' },
});
