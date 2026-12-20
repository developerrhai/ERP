// Engineering's view of the Customer Drawing Master (client flow 1220): Drawing Control lists every drawing with its
// files; Technical Review lists the ones still to be accepted or rejected.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { api, ApiError, download } from '../../lib/api';
import { useLoad } from '../../lib/useLoad';

interface Drawing {
  id: string;
  code: string;
  drawingNumber?: string;
  revision?: string;
  customerName?: string;
  drawingTitle?: string;
  partName?: string;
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
          <Link className="btn" to="/m/sales-drawings">Customer Drawing Master</Link>
        </div>
      </div>
      {load.error ? <p role="alert">{load.error}</p> : null}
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
