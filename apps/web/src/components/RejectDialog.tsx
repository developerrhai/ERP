// "Why are you saying no?" — the one dialog the module approval screens use to refuse something with a written reason.
import { useState } from 'react';
import { toUiMessage } from '../lib/errors';
import { ErrorMessage } from './ErrorMessage';
import { Modal } from './Modal';

const MIN_REASON = 10;

export function RejectDialog({
  title,
  sub,
  onClose,
  onConfirm,
}: {
  title: string;
  sub?: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    if (reason.trim().length < MIN_REASON) {
      setError('Write the reason (at least 10 characters).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason.trim());
    } catch (e) {
      setError(toUiMessage(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      size="sm"
      title={title}
      {...(sub ? { sub } : {})}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn danger" disabled={busy} onClick={() => void go()}>
            {busy ? 'Working…' : 'Reject'}
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="field">
        <label htmlFor="reject-reason">Reason *</label>
        <textarea id="reject-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <span className="v8-sub">At least 10 characters. The person who asked will see this.</span>
      </div>
    </Modal>
  );
}
