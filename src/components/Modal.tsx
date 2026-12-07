import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, onClose, disabled, wide, children }: {
  title: string; onClose: () => void; disabled?: boolean; wide?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className={wide ? 'modal modal-wide' : 'modal'} aria-label={title}
    onCancel={(event) => { event.preventDefault(); if (!disabled) onClose(); }}>
    <div className="modal-heading"><h2>{title}</h2><button className="icon-button" type="button" aria-label="关闭"
      disabled={disabled} onClick={onClose}><X size={19} /></button></div>
    {children}
  </dialog>;
}
