// Dialogs shared by the master workspaces: the documents of one record, and "Submit Selected" (send several ticked records
// to one department for approval, each as its own tracked hand-over).
import { useEffect, useState } from 'react';
import { toUiError } from '../../lib/errors';
import { workApi, type Dept } from '../../lib/workApi';
import { DocumentsPanel } from '../../pages/generic/DocumentsPanel';
import type { PageSchema } from '../../pages/generic/engineApi';
import { WorkflowStrip } from '../WorkflowStrip';
import { Modal } from '../Modal';

export function RecordDocsModal({
  docType,
  docId,
  docNo,
  status,
  canEdit,
  onClose,
  onChanged,
}: {
  docType: string;
  docId: string;
  docNo: string;
  status: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  return (
    <Modal
      title={`Documents · ${docNo}`}
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <WorkflowStrip docType={docType} docId={docId} />
      <DocumentsPanel
        schema={{ pageId: docType } as unknown as PageSchema}
        row={{ id: docId, code: docNo, status }}
        canEdit={canEdit}
        {...(onChanged ? { onChanged } : {})}
      />
    </Modal>
  );
}

export interface DocTarget {
  key: string;
  docType: string;
  docId: string;
  docNo: string;
  status: string;
}

/** The Documents tab: pick a record and its documents open in the same pop-up as the row's Docs button. */
export function DocumentsTabBar({
  records,
  canEdit,
  onChanged,
  openKey,
}: {
  records: DocTarget[];
  canEdit: boolean;
  onChanged?: () => void;
  /** a record another button asked to see the documents of: its pop-up opens at once */
  openKey?: string;
}) {
  const [chosen, setChosen] = useState('');
  const [open, setOpen] = useState(false);
  const asked = records.some((t) => t.key === openKey) ? openKey : undefined;
  useEffect(() => {
    if (!asked) return;
    setChosen(asked);
    setOpen(true);
  }, [asked]);
  const target = records.find((t) => t.key === chosen) ?? records[0];
  if (!target) return <p className="v8-sub">There is no record yet to add documents to.</p>;
  return (
    <div className="toolbar sv40-doc-pick">
      <label className="v8-sub">
        Record{' '}
        <select aria-label="Record for documents" value={target.key} onChange={(e) => setChosen(e.target.value)}>
          {records.map((t) => (
            <option key={t.key} value={t.key}>
              {t.docNo}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="btn primary" onClick={() => setOpen(true)}>
        Add / view documents
      </button>
      {open ? (
        <RecordDocsModal
          docType={target.docType}
          docId={target.docId}
          docNo={target.docNo}
          status={target.status}
          canEdit={canEdit}
          onClose={() => setOpen(false)}
          {...(onChanged ? { onChanged } : {})}
        />
      ) : null}
    </div>
  );
}

export interface SubmitTarget {
  docId: string;
  docNo: string;
}

export function SubmitSelectedDialog({
  docType,
  targets,
  onClose,
  onDone,
}: {
  docType: string;
  targets: SubmitTarget[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [depts, setDepts] = useState<Dept[]>([]);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('Please review and approve these records.');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void workApi.departments().then(setDepts, () => setDepts([]));
  }, []);

  async function send(): Promise<void> {
    if (!to) {
      setError('Choose the department that has to approve them.');
      return;
    }
    setBusy(true);
    setError('');
    let sent = 0;
    const refused: string[] = [];
    for (const t of targets) {
      try {
        await workApi.forward({
          docType,
          docId: t.docId,
          docNo: t.docNo,
          toDepartmentId: to,
          workStatus: 'Review Required',
          handoverNote: note.trim() || null,
        });
        sent += 1;
      } catch (e) {
        const u = toUiError(e);
        refused.push(`${t.docNo}: ${Object.values(u.fields)[0] ?? u.message}`);
      }
    }
    setBusy(false);
    if (sent === 0) {
      setError(refused.join(' '));
      return;
    }
    onDone(
      refused.length
        ? `Submitted ${sent}; ${refused.length} could not be submitted (${refused[0]}).`
        : `Submitted ${sent} record${sent === 1 ? '' : 's'} for approval.`,
    );
  }

  return (
    <Modal
      size="sm"
      title="Submit Selected"
      sub={`${targets.length} record${targets.length === 1 ? '' : 's'} for approval`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void send()}>
            {busy ? 'Submitting…' : 'Submit'}
          </button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="error-text">
          {error}
        </p>
      ) : null}
      <div className="field">
        <label htmlFor="ss-to">Approving Department *</label>
        <select id="ss-to" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose a department</option>
          {depts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="ss-note">Note</label>
        <textarea id="ss-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}
