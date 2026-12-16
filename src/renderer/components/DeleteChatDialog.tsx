import { useLayoutEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Dict } from '../i18n';
import { errorText } from '../utils';

type Props = {
  name: string;
  dict: Dict;
  title?: string;
  prefix?: string;
  suffix?: string;
  confirmLabel?: string;
  onConfirm(): Promise<void>;
  onClose(): void;
};

export function DeleteChatDialog({ name, dict, title, prefix, suffix, confirmLabel, onConfirm, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useLayoutEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  const confirm = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setFailure(errorText(error));
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <dialog className="delete-chat" ref={ref} aria-labelledby="delete-title"
      aria-describedby="delete-notice" aria-busy={busy}
      onCancel={event => { event.preventDefault(); if (!submitting.current) onClose(); }}
      onClick={event => { if (event.target === event.currentTarget && !submitting.current) onClose(); }}>
      <div>
        <h2 id="delete-title"><Trash2 size={18} />{title ?? dict.deleteSession}</h2>
        <p id="delete-notice" title={name}>
          {prefix ?? dict.deletePrefix}<span id="delete-name">{name}</span>{suffix ?? dict.deleteSuffix}
        </p>
        {failure && <p role="alert">{failure}</p>}
        <footer>
          <button type="button" autoFocus disabled={busy} onClick={onClose}>{dict.cancelBtn}</button>
          <button type="button" className="delete-confirm" disabled={busy} onClick={confirm}>
            {busy ? dict.deletingChat : (confirmLabel ?? title ?? dict.deleteSession)}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
