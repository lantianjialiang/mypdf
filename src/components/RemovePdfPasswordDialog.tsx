import { useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { download } from '../lib/download';
import { Modal } from './Modal';

export function RemovePdfPasswordDialog({ onClose, onSuccess }: {
  onClose: () => void;
  onSuccess: (name: string) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const { removePdfPassword } = await import('../lib/pdfium');
      const bytes = await removePdfPassword(new Uint8Array(await file.arrayBuffer()), password);
      const name = file.name.replace(/\.pdf$/i, '') + '-无密码.pdf';
      download(bytes, name, 'application/pdf');
      onSuccess(name);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法移除 PDF 密码。');
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="移除 PDF 密码" onClose={onClose} disabled={busy}>
    <form onSubmit={unlock}>
      <label className="form-field">PDF 文件
        <input type="file" accept=".pdf,application/pdf" required disabled={busy} onChange={(event) => {
          setFile(event.currentTarget.files?.[0] ?? null);
          setPassword('');
          setError('');
        }} />
      </label>
      <label className="form-field">PDF 密码
        <input type="password" value={password} autoComplete="off" disabled={busy} aria-describedby="unlock-password-hint"
          onChange={(event) => { setPassword(event.target.value); setError(''); }} />
      </label>
      <p className="dialog-hint" id="unlock-password-hint">如果原 PDF 打开时无需输入密码，可将密码留空。</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {busy && <p className="dialog-hint" role="status">正在移除密码…</p>}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>取消</button>
        <button type="submit" className="primary" disabled={!file || busy}><Download size={17} />下载无密码 PDF</button>
      </div>
    </form>
  </Modal>;
}
