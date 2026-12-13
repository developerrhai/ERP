// Project Creation (CRM / Sales SRS 2.5): every approved customer PO, with one button to create its project and one to
// open its CONWIP card.
import { useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { toUiError } from '../../lib/errors';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { inr, PageHead } from '../finance/shared';
import { ConwipDialog } from './ConwipDialog';
import { crmApi, type ProjectRow } from './crmApi';

export function ProjectCreationPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const list = useLoad(() => crmApi.projectRows(), []);
  const [creating, setCreating] = useState<ProjectRow | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState<string | null>(null);

  async function create(): Promise<void> {
    if (!creating) return;
    setBusy(true);
    setError('');
    try {
      const p = await crmApi.createProject(creating.orderId, name.trim());
      toast(`Project ${p.code} created.`);
      setCreating(null);
      list.reload();
      setCard(p.id);
    } catch (e) {
      const ui = toUiError(e);
      setError(Object.values(ui.fields).join(' ') || ui.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="Project Creation" sub="Create the project of an approved customer PO, fill its CONWIP card, then move it forward." />
      {list.error ? <ErrorMessage onReload={list.reload}>{list.error}</ErrorMessage> : null}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Project ID</th>
              <th scope="col">Project name</th>
              <th scope="col">Customer</th>
              <th scope="col">Customer PO</th>
              <th scope="col">SO No.</th>
              <th scope="col">Value</th>
              <th scope="col">CONWIP card</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(list.data ?? []).length === 0 ? (
              <tr className="empty-row">
                <td colSpan={8}>{list.loading ? 'Loading…' : 'No approved customer PO yet. Approve one on the Customer PO page first.'}</td>
              </tr>
            ) : null}
            {(list.data ?? []).map((r) => (
              <tr key={r.orderId}>
                <td>{r.projectCode ?? '—'}</td>
                <td>{r.projectName ?? '—'}</td>
                <td>{r.customerName}</td>
                <td>{r.customerPoNo ?? '—'}</td>
                <td>{r.orderNo ?? '—'}</td>
                <td>{inr(r.total)}</td>
                <td>{r.projectId ? (r.cardSaved ? 'Filled' : 'Not filled') : '—'}</td>
                <td>
                  <div className="actions">
                    {r.projectId ? (
                      <button type="button" className="btn sm" onClick={() => setCard(r.projectId)}>
                        CONWIP Card
                      </button>
                    ) : actions.add ? (
                      <button
                        type="button"
                        className="btn sm primary"
                        onClick={() => {
                          setCreating(r);
                          setName(`${r.customerName} - PO ${r.customerPoNo ?? r.orderNo ?? ''}`.slice(0, 120));
                          setError('');
                        }}
                      >
                        Create Project
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {creating ? (
        <Modal
          title="Create project"
          sub={`${creating.customerName} · ${creating.orderNo ?? ''} · PO ${creating.customerPoNo ?? '—'}`}
          size="sm"
          onClose={() => setCreating(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setCreating(null)}>
                Cancel
              </button>
              <button type="button" className="btn primary" disabled={busy || name.trim().length < 3} onClick={() => void create()}>
                {busy ? 'Creating…' : 'Create'}
              </button>
            </>
          }
        >
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          <div className="field">
            <label htmlFor="pc-name">Project name *</label>
            <input id="pc-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </div>
        </Modal>
      ) : null}
      {card ? (
        <ConwipDialog
          projectId={card}
          canEdit={actions.edit}
          onClose={() => {
            setCard(null);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}
