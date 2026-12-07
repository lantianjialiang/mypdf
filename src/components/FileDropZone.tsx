import { ArrowUpRight, FileText, FolderOpen, ImagePlus, Merge, ShieldCheck } from 'lucide-react';

export function FileDropZone({ onOpen, onImages, busy, dragging }: { onOpen: () => void; onImages: () => void; busy: boolean; dragging: boolean }) {
  return <div className={'welcome' + (dragging ? ' is-dragging' : '')}>
    <div className="welcome-card">
      <div className="document-art" aria-hidden="true">
        <div className="art-grid" />
        <div className="art-sheet art-back" />
        <div className="art-sheet art-front">
          <FileText size={33} strokeWidth={1.65} />
          <span>PDF</span>
        </div>
        <div className="art-arrow"><ArrowUpRight size={19} strokeWidth={2.5} /></div>
        <i className="art-spark spark-a">✦</i><i className="art-spark spark-b">✧</i>
      </div>
      <h1>打开 PDF 开始编辑</h1>
      <p>将 PDF 拖到这里，或从电脑中选择文件。</p>
      <button className="primary choose-file" onClick={onOpen} disabled={busy}><FolderOpen size={17} />{busy ? '正在读取…' : '选择 PDF 文件'}</button>
      <button className="secondary choose-file" onClick={onImages} disabled={busy}><ImagePlus size={17} />图片合成 PDF</button>
      <div className="welcome-tip"><Merge size={14} />可一次打开多个 PDF 并合并编辑</div>
    </div>
    <div className="privacy-note"><ShieldCheck size={16} />文件始终留在你的设备上</div>
  </div>;
}
