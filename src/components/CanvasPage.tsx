import { useEffect, useState } from 'react';
import type { PageState } from '../types';
import { pageDimensions, renderPageToCanvas } from '../lib/pdfjs';

export function CanvasPage({ page, width, full = false }: { page: PageState; width: number; full?: boolean }) {
  const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const dimensions = pageDimensions(page, full);
  const height = width * dimensions.height / dimensions.width;

  useEffect(() => {
    let active = true;
    setError('');
    let rendering: ReturnType<typeof renderPageToCanvas> | undefined;
    async function paint() {
      for (const mode of ['normal', 'conservative', 'pdfium'] as const) {
        if (!active) return;
        const canvas = document.createElement('canvas');
        try {
          rendering = renderPageToCanvas(page, canvas, width, full, mode);
          await rendering.promise;
          if (active) setFrame(canvas);
          return;
        } catch (error) {
          if (active && mode === 'pdfium') {
            console.warn('PDF preview failed', error);
            setError('无法渲染此页面');
          }
        }
      }
    }
    void paint();
    return () => { active = false; rendering?.cancel(); };
  }, [page, width, full, retry]);

  return <div className="canvas-page" style={{ width, height }} aria-label="PDF 页面预览">
    <div className="canvas-frame" ref={(node) => {
      if (node && frame && node.firstChild !== frame) node.replaceChildren(frame);
    }} />
    {error && (width >= 180 ? <div className="canvas-message"><span>{error}</span><button className="secondary" onClick={() => setRetry((value) => value + 1)}>重试</button></div>
      : <span className="canvas-message">{error}</span>)}
    {!frame && !error && <span className="page-spinner" />}
  </div>;
}
