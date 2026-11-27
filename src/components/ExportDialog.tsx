import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { useDocStore } from '../store/useDocStore';
import { download } from '../lib/download';
import { parsePageRange } from '../lib/pageRange';
import type { ExportRequest, ExportResponse } from '../workers/pdfWorker';
import type { PageState } from '../types';
import { Modal } from './Modal';

export function ExportDialog({ intent, onClose, onSuccess }: { intent: 'export' | 'merge' | 'split'; onClose: () => void; onSuccess: (name: string) => void }) {
  const { sources, pages, currentId, selectedIds, markSaved } = useDocStore();
  const currentSource = sources.find((source) => source.id === pages.find((page) => page.id === currentId)?.sourceId);
  const currentPages = currentSource ? pages.filter((page) => page.sourceId === currentSource.id) : [];
  const [name, setName] = useState((sources[0]?.name.replace(/\.pdf$/i, '') ?? 'document') + (intent === 'merge' ? '_merged.pdf' : intent === 'split' ? '_split.zip' : '_edited.pdf'));
  const [mode, setMode] = useState(intent === 'split' ? 'split' : 'all');
  const [range, setRange] = useState('');
  const [partSize, setPartSize] = useState('2');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const workerRef = useRef<Worker | null>(null);
  useEffect(() => () => workerRef.current?.terminate(), []);

  function cancel() {
    workerRef.current?.terminate();
    workerRef.current = null;
    onClose();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (workerRef.current) return;
    setError('');
    try {
      const stem = name.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\.(pdf|zip)$/i, '').trim();
      if (!stem) throw new Error('请输入文件名。');
      let groups: PageState[][] = [pages];
      if (mode === 'source') groups = [currentPages];
      if (mode === 'selected') groups = [pages.filter((page) => selectedIds.includes(page.id))];
      if (mode === 'range') groups = [parsePageRange(range, pages.length).map((index) => pages[index])];
      if (mode === 'groups') {
        const ranges = range.split(/[;；]/);
        if (ranges.length < 2) throw new Error('至少输入两组页码，并用分号分隔。');
        groups = ranges.map((group) => parsePageRange(group, pages.length).map((index) => pages[index]));
      }
      if (mode === 'split') {
        const size = Number(partSize);
        if (!Number.isInteger(size) || size < 1 || size > pages.length) throw new Error('请输入有效的每份页数。');
        groups = [];
        for (let index = 0; index < pages.length; index += size) groups.push(pages.slice(index, index + size));
      }
      const useZip = groups.length > 1;
      const outputName = stem + (useZip ? '.zip' : '.pdf');
      const names = groups.map((_, index) => (useZip ? `${stem}_${index + 1}` : stem) + '.pdf');
      const usedSources = new Set(groups.flat().map((page) => page.sourceId));
      const worker = new Worker(new URL('../workers/pdfWorker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const fail = (message: string) => {
        worker.terminate();
        workerRef.current = null;
        setProgress(null);
        setError(message);
      };
      worker.onerror = () => fail('导出失败，请重试。');
      worker.onmessageerror = () => fail('无法读取导出结果，请重试。');
      worker.onmessage = ({ data }: MessageEvent<ExportResponse>) => {
        if ('progress' in data) setProgress(data.progress);
        if ('error' in data) fail(data.error);
        if ('bytes' in data) {
          try {
            download(data.bytes, outputName, useZip ? 'application/zip' : 'application/pdf');
            if (new Set(groups.flat().map((page) => page.id)).size === pages.length) markSaved(pages);
            onSuccess(outputName);
          } catch {
            fail('无法下载导出的文件。');
          }
        }
      };
      setProgress(0);
      const workerSources = sources.filter((source) => usedSources.has(source.id))
        .map((source) => ({ ...source, bytes: new Uint8Array(source.bytes) }));
      worker.postMessage({ sources: workerSources, groups, names } satisfies ExportRequest,
        workerSources.map((source) => source.bytes.buffer));
    } catch (error) {
      workerRef.current?.terminate();
      workerRef.current = null;
      setProgress(null);
      setError(error instanceof Error ? error.message : '无法导出 PDF。');
    }
  }

  const title = intent === 'merge' ? '合并 PDF' : intent === 'split' ? '拆分 PDF' : '导出 PDF';
  return <Modal title={title} onClose={cancel}>
    <form onSubmit={submit}>
      <fieldset disabled={progress !== null}>
        <label className="form-field">文件名<input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        {intent === 'merge' && <p className="dialog-hint">按当前工作区顺序合并 {pages.length} 页为一份 PDF。</p>}
        {intent !== 'merge' && <label className="form-field">{intent === 'split' ? '拆分方式' : '导出范围'}<select value={mode} onChange={(event) => { setMode(event.target.value); setError(''); }}>
          {intent === 'export' && <><option value="all">全部页面（{pages.length}）</option><option value="selected" disabled={!selectedIds.length}>选中的页面（{selectedIds.length}）</option>
          {currentSource && <option value="source">当前文件（{currentPages.length} 页）</option>}
          <option value="range">指定页码</option></>}
          <option value="split">按固定页数拆分</option><option value="groups">按多组页码拆分</option>
        </select></label>}
        {mode === 'groups' && <label className="form-field">拆分页码组<input value={range} placeholder="例如 1-3;4-6;7" required onChange={(event) => setRange(event.target.value)} /><small>每组生成一份 PDF，最终打包成 ZIP。</small></label>}
        {mode === 'range' && <label className="form-field">页码范围<input value={range} placeholder="例如 1-3,5" required onChange={(event) => setRange(event.target.value)} /></label>}
        {mode === 'split' && <label className="form-field">每份页数<input value={partSize} type="number" required min={1} max={pages.length}
          onChange={(event) => setPartSize(event.target.value)} /><small>多份 PDF 会打包为 ZIP 下载。</small></label>}
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      {progress !== null && <progress aria-label="导出进度" value={progress} max={1} />}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={cancel}>{progress === null ? '取消' : '取消导出'}</button>
        <button type="submit" className="primary" disabled={progress !== null}><Download size={17} />{progress !== null ? `正在导出 ${Math.round(progress * 100)}%` : '下载文件'}</button>
      </div>
    </form>
  </Modal>;
}
