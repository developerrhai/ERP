// Engineering's view of the Customer Drawing Master (client flow 1220): Drawing Control lists every drawing with its
// files; Technical Review lists the ones still to be accepted or rejected.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorMessage } from '../../components/ErrorMessage';
import { FilePreview } from '../../components/FilePreview';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { api, ApiError, download } from '../../lib/api';
import { dotDate } from '../../lib/printSheet';
import { lookupCustomers, type Option } from '../../lib/scmApi';
import { toUiError } from '../../lib/errors';
import { usePagePermissions } from '../../lib/usePagePermissions';
import { useLoad } from '../../lib/useLoad';
import { ACCEPT } from '../generic/phase4Api';
import { LookupCombo } from '../procurement/DocPage';

interface Drawing {
  id: string;
  code: string;
  drawingNumber?: string;
  revision?: string;
  customerName?: string;
  drawingTitle?: string;
  partName?: string;
  partNumber?: string;
  partDescription?: string;
  receivedDate?: string;
  projectCode?: string;
  reviewStatus?: 'ACCEPTED' | 'REJECTED';
  reviewRemarks?: string;
  files: { id: string; title: string }[];
}

const fail = (e: unknown): string => (e instanceof ApiError ? e.message : 'That did not work.');

export function DrawingControlPage({ mode, canReview }: { mode: 'control' | 'review'; canReview: boolean }) {
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const [reject, setReject] = useState<Drawing | null>(null);
  const [remarks, setRemarks] = useState('');
  const perms = usePagePermissions('eng-drawing-control');
  const [adding, setAdding] = useState(false);
  const [upload, setUpload] = useState<Drawing | null>(null);
  const [preview, setPreview] = useState<{ d: Drawing; f: { id: string; title: string } } | null>(null);
  const load = useLoad(() => api<Drawing[]>('/engineering/drawings'), [tick]);
  const rows = (load.data ?? []).filter((d) => mode === 'control' || !d.reviewStatus);

  async function open(d: Drawing, fileId: string): Promise<void> {
    try {
      const f = await download(`/engineering/drawings/${d.id}/files/${fileId}`);
      const url = URL.createObjectURL(f.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = f.filename ?? 'drawing';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast(fail(e));
    }
  }

  async function decide(d: Drawing, decision: 'ACCEPTED' | 'REJECTED', why?: string): Promise<void> {
    try {
      await api(`/engineering/drawings/${d.id}/review`, { method: 'POST', body: { decision, ...(why ? { remarks: why } : {}) } });
      toast(decision === 'ACCEPTED' ? 'Drawing accepted.' : 'Drawing rejected.');
      setReject(null);
      setRemarks('');
      setTick((n) => n + 1);
    } catch (e) {
      toast(fail(e));
    }
  }

  return (
    <div className="dash-page">
      <div className="page-head">
        <div>
          <h1>{mode === 'control' ? 'Drawing Control' : 'Technical Review'}</h1>
          <p className="muted">{mode === 'control' ? 'Drawings added in the Customer Drawing Master arrive here.' : 'Drawings waiting for Engineering to accept or reject.'}</p>
        </div>
        <div className="actions">
          {mode === 'control' && perms.actions.add ? <button type="button" className="btn primary" onClick={() => setAdding(true)}>＋ Add Drawing</button> : null}
          <Link className="btn" to="/m/sales-drawings">Customer Drawing Master</Link>
        </div>
      </div>
      {load.error ? <p role="alert">{load.error}</p> : null}
      {mode === 'control' ? (
        <ControlTable
          rows={rows}
          canAdd={perms.actions.add}
          canUpload={perms.actions.edit}
          loading={load.loading}
          onView={(d, f) => setPreview({ d, f })}
          onUpload={(d) => setUpload(d)}
        />
      ) : (
      <div className="card">
          <div className="table-wrap">
            <table className="register-table">
              <thead>
                <tr><th>Drawing No</th><th>Rev</th><th>Customer</th><th>Title / Part</th><th>Project</th><th>Files</th><th>Review</th>{mode === 'review' ? <th>Action</th> : null}</tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td><b>{d.drawingNumber || d.code}</b></td>
                    <td>{d.revision || '-'}</td>
                    <td>{d.customerName || '-'}</td>
                    <td>{[d.drawingTitle, d.partName].filter(Boolean).join(' / ') || '-'}</td>
                    <td>{d.projectCode || '-'}</td>
                    <td>
                      {d.files.length === 0 ? '-' : d.files.map((f) => (
                        <button key={f.id} type="button" className="btn sm" onClick={() => void open(d, f.id)}>{f.title}</button>
                      ))}
                    </td>
                    <td>{d.reviewStatus === 'ACCEPTED' ? 'Accepted' : d.reviewStatus === 'REJECTED' ? `Rejected: ${d.reviewRemarks ?? ''}` : 'Waiting'}</td>
                    {mode === 'review' ? (
                      <td className="row-actions">
                        <button type="button" className="btn sm primary" disabled={!canReview} onClick={() => void decide(d, 'ACCEPTED')}>Accept</button>
                        <button type="button" className="btn sm danger" disabled={!canReview} onClick={() => setReject(d)}>Reject</button>
                      </td>
                    ) : null}
                  </tr>
                ))}
                {load.data && rows.length === 0 ? <tr><td colSpan={mode === 'review' ? 8 : 7}>{mode === 'review' ? 'Nothing is waiting for review.' : 'No drawing yet. Add one in the Customer Drawing Master.'}</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {adding ? <AddDrawing onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setTick((n) => n + 1); }} /> : null}
      {upload ? <UploadDrawing d={upload} onClose={() => setUpload(null)} onSaved={() => { setUpload(null); setTick((n) => n + 1); }} /> : null}
      {preview ? (
        <FilePreview
          source={{ title: preview.f.title, load: () => download(`/engineering/drawings/${preview.d.id}/files/${preview.f.id}`) }}
          onClose={() => setPreview(null)}
        />
      ) : null}
      {reject ? (
        <Modal
          title="Reject drawing"
          sub={reject.drawingNumber || reject.code}
          size="sm"
          onClose={() => setReject(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setReject(null)}>Cancel</button>
              <button type="button" className="btn danger" disabled={!remarks.trim()} onClick={() => void decide(reject, 'REJECTED', remarks.trim())}>Reject</button>
            </>
          }
        >
          <label>Reason<textarea value={remarks} maxLength={500} onChange={(e) => setRemarks(e.target.value)} /></label>
        </Modal>
      ) : null}
    </div>
  );
}

/** The seven columns of the client's Drawing Control sheet; Docs holds Upload and View. */
function ControlTable({ rows, canAdd, canUpload, loading, onView, onUpload }: {
  rows: Drawing[];
  canAdd: boolean;
  canUpload: boolean;
  loading: boolean;
  onView: (d: Drawing, f: { id: string; title: string }) => void;
  onUpload: (d: Drawing) => void;
}) {
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="register-table">
          <thead>
            <tr>
              <th scope="col">Customer Name</th>
              <th scope="col">Drawing No.</th>
              <th scope="col">Part No.</th>
              <th scope="col">Part Description</th>
              <th scope="col">Drawing Revision</th>
              <th scope="col">Received Date</th>
              <th scope="col">Docs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id}>
                <td>{d.customerName || '-'}</td>
                <td><b>{d.drawingNumber || d.code}</b></td>
                <td>{d.partNumber || '-'}</td>
                <td>{d.partDescription || d.partName || d.drawingTitle || '-'}</td>
                <td>{d.revision ? (/^rev/i.test(d.revision) ? d.revision : `Rev ${d.revision}`) : '-'}</td>
                <td>{d.receivedDate ? dotDate(d.receivedDate) : '-'}</td>
                <td className="row-actions">
                  <button type="button" className="btn sm" disabled={!canUpload} title={canUpload ? 'Attach a new or revised drawing' : 'You need Edit permission to upload'} onClick={() => onUpload(d)}>
                    Upload
                  </button>
                  {d.files.length === 0 ? (
                    <button type="button" className="btn sm" disabled title="No drawing file uploaded yet">View</button>
                  ) : (
                    d.files.map((f, i) => (
                      <button key={f.id} type="button" className="btn sm" title={f.title} onClick={() => onView(d, f)}>
                        {d.files.length > 1 ? `View ${i + 1}` : 'View'}
                      </button>
                    ))
                  )}
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 ? (
              <tr><td colSpan={7}>{canAdd ? 'No drawing yet. Use ＋ Add Drawing.' : 'No drawing yet.'}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AddDrawing({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [customerId, setCustomerId] = useState('');
  const [customer, setCustomer] = useState('');
  const [f, setF] = useState({ drawingNumber: '', partNumber: '', partDescription: '', revision: '', receivedDate: new Date().toISOString().slice(0, 10) });
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string): void => setF((x) => ({ ...x, [k]: v }));

  async function save(): Promise<void> {
    setError('');
    if (!customer) return setError('Choose the customer.');
    if (!f.drawingNumber.trim()) return setError('Enter the drawing number.');
    setBusy(true);
    let id = '';
    try {
      const made = await api<{ id: string }>('/engineering/drawings', {
        method: 'POST',
        body: { customerName: customer, drawingNumber: f.drawingNumber.trim(), ...(f.partNumber.trim() ? { partNumber: f.partNumber.trim() } : {}), ...(f.partDescription.trim() ? { partDescription: f.partDescription.trim() } : {}), ...(f.revision.trim() ? { revision: f.revision.trim() } : {}), receivedDate: f.receivedDate },
      });
      id = made.id;
    } catch (e) {
      const ui = toUiError(e);
      setError(Object.values(ui.fields).join(' ') || ui.message);
      setBusy(false);
      return;
    }
    const picked = file.current?.files?.[0];
    if (picked) {
      try {
        const form = new FormData();
        form.set('file', picked);
        await api(`/engineering/drawings/${id}/files`, { method: 'POST', body: form });
      } catch (e) {
        toast(`Drawing saved, but the file was not uploaded: ${toUiError(e).message}`);
        return onSaved();
      }
    }
    toast('Drawing saved in Drawing Control and the Customer Drawing Master.');
    onSaved();
  }

  return (
    <Modal
      title="Add Drawing"
      sub="Saved in the Customer Drawing Master as well."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="dc-customer">Customer Name *</label>
          <LookupCombo<Option> id="dc-customer" value={customerId} known={customer} search={lookupCustomers} label={(o) => o.label} onPick={(o) => { setCustomerId(o?.id ?? ''); setCustomer(o?.label ?? ''); }} />
        </div>
        <div className="field"><label htmlFor="dc-no">Drawing No. *</label><input id="dc-no" value={f.drawingNumber} maxLength={60} onChange={(e) => set('drawingNumber', e.target.value)} /></div>
        <div className="field"><label htmlFor="dc-part">Part No.</label><input id="dc-part" value={f.partNumber} maxLength={60} onChange={(e) => set('partNumber', e.target.value)} /></div>
        <div className="field"><label htmlFor="dc-desc">Part Description</label><input id="dc-desc" value={f.partDescription} maxLength={200} onChange={(e) => set('partDescription', e.target.value)} /></div>
        <div className="field"><label htmlFor="dc-rev">Drawing Revision</label><input id="dc-rev" value={f.revision} maxLength={20} placeholder="e.g. Rev 0 / 3.1 / 5.1" onChange={(e) => set('revision', e.target.value)} /></div>
        <div className="field"><label htmlFor="dc-date">Received Date</label><input id="dc-date" type="date" value={f.receivedDate} onChange={(e) => set('receivedDate', e.target.value)} /></div>
        <div className="field"><label htmlFor="dc-file">Drawing file (PDF / image)</label><input id="dc-file" ref={file} type="file" accept={ACCEPT} /></div>
      </div>
    </Modal>
  );
}

function UploadDrawing({ d, onClose, onSaved }: { d: Drawing; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const file = useRef<HTMLInputElement>(null);
  const [rev, setRev] = useState(d.revision ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(): Promise<void> {
    const picked = file.current?.files?.[0];
    if (!picked) return setError('Choose the drawing file first.');
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('revision', rev.trim());
      form.set('file', picked);
      await api(`/engineering/drawings/${d.id}/files`, { method: 'POST', body: form });
      toast('Drawing uploaded.');
      onSaved();
    } catch (e) {
      setError(toUiError(e).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      size="sm"
      title="Upload drawing"
      sub={d.drawingNumber || d.code}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>{busy ? 'Uploading…' : 'Upload'}</button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="field"><label htmlFor="up-file">Drawing file (PDF / image)</label><input id="up-file" ref={file} type="file" accept={ACCEPT} /></div>
      <div className="field"><label htmlFor="up-rev">Drawing Revision</label><input id="up-rev" value={rev} maxLength={20} placeholder="Change it when this is a revised drawing" onChange={(e) => setRev(e.target.value)} /></div>
    </Modal>
  );
}
