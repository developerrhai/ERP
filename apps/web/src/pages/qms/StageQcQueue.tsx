// The QC / NDT hold gate (client flow 1220): jobs standing on a QC step of their route wait here for a pass.
import { useState } from 'react';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import { useLoad } from '../../lib/useLoad';

interface Waiting {
  id: string;
  jobNo: string;
  partName: string;
  currentProcess: string;
  currentUnitName: string;
  qualityApproval: string | null;
}

export function StageQcQueue({ canDecide }: { canDecide: boolean }) {
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const load = useLoad(() => api<Waiting[]>('/routing/qc-queue'), [tick]);
  const rows = load.data ?? [];
  if (rows.length === 0) return null;

  async function decide(id: string, result: 'PASSED' | 'FAILED'): Promise<void> {
    try {
      await api(`/routing/job-routes/${id}/qc`, { method: 'POST', body: { result } });
      toast(result === 'PASSED' ? 'Passed. The job can move to its next step.' : 'Marked failed. The job stays on hold.');
      setTick((n) => n + 1);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'That did not work.');
    }
  }

  return (
    <div className="card">
      <h2>Jobs on QC hold</h2>
      <div className="table-wrap">
        <table className="register-table">
          <thead>
            <tr><th>Job</th><th>Part</th><th>Process</th><th>Plant</th><th>State</th><th>Action</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><b>{r.jobNo}</b></td>
                <td>{r.partName}</td>
                <td>{r.currentProcess}</td>
                <td>{r.currentUnitName}</td>
                <td>{r.qualityApproval === 'FAILED' ? 'Failed' : 'Waiting'}</td>
                <td className="row-actions">
                  <button type="button" className="btn sm primary" disabled={!canDecide} onClick={() => void decide(r.id, 'PASSED')}>Pass</button>
                  <button type="button" className="btn sm danger" disabled={!canDecide} onClick={() => void decide(r.id, 'FAILED')}>Fail</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
