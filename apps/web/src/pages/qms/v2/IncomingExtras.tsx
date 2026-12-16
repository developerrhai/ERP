// Incoming Quality: the sheet selector (Incoming RM inspection / Supplier ISIR report) and the two inner tabs, Pending
// Acceptance (usage decision, Hold or Return with a comment) and Record Doc. Format.
import { ExtraCells, ExtraHead } from '../../../components/ExtraColumns';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useToast } from '../../../components/Toast';
import { qget, qlist, qpost } from '../../../lib/qmsApi';
import { useLoad } from '../../../lib/useLoad';
import { usePagePermissions } from '../../../lib/usePagePermissions';
import type { ActionSet } from '../../../types';
import { dmy, Empty, ErrorBox, PageHead, Pill } from '../../finance/shared';
import { useFrame } from '../../frame/V40TabFrame';
import { InspectionPage, InspectionPageBody, resultWord, SheetEditor } from '../InspectionPages';
import { STATUS_TONE, Tabs } from '../Shared';
import { RecordFormats } from './RecordFormats';
import { CommentDialog } from './shared';

interface QueueRow {
  id: string;
  number: string;
  docDate: string;
  status: string;
  result: string | null;
  resultNote: string | null;
  returnComment: string | null;
  version: number;
  lotQty: string | null;
  supplierName: string | null;
  itemName: string | null;
  inspectorName: string | null;
}

function Queue({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const [sheet, setSheet] = useState<string | null>(null);
  const [back, setBack] = useState<QueueRow | null>(null);
  const load = useLoad(() => qget<{ rows: QueueRow[] }>('/incoming/queue'), [tick]);
  // which of the waiting sheets are on hold
  const held = useLoad(() => qlist<{ id: string; decision: string | null }>('/inspections', { kind: 'INCOMING', status: 'Submitted', size: 200 }), [tick]);
  const onHold = new Set((held.data?.rows ?? []).filter((r) => r.decision === 'HOLD').map((r) => r.id));
  const reload = (): void => setTick((n) => n + 1);
  const rows = (load.data?.rows ?? []).filter((r) => r.status === 'Submitted');
  return (
    <>
      <p className="qv-note">Submitted sheets waiting for the usage decision, including lots on hold. Return sends one back to the inspector and needs a comment.</p>
      <ErrorBox message={load.error} />
      <div className="card table-wrap">
        <table className="register-table plain">
          <thead>
            <tr>
              <th>Inspection No</th>
              <th>Date</th>
              <th>Vendor</th>
              <th>Material</th>
              <th>Received Qty</th>
              <th>Result</th>
              <th>Inspector</th>
              <ExtraHead />
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <button type="button" className="link" onClick={() => setSheet(r.id)}>
                    {r.number}
                  </button>
                  {r.returnComment ? <small className="qv-sub">Returned: {r.returnComment}</small> : null}
                </td>
                <td>{dmy(r.docDate)}</td>
                <td>{r.supplierName ?? '—'}</td>
                <td>{r.itemName ?? '—'}</td>
                <td className="num">{r.lotQty === null ? '—' : Number(r.lotQty).toLocaleString('en-IN')}</td>
                <td>
                  {r.result ? <Pill tone={STATUS_TONE[r.result]}>{resultWord('INCOMING', r.result)}</Pill> : '—'}{' '}
                  {onHold.has(r.id) ? <Pill tone={STATUS_TONE.HOLD}>Hold</Pill> : null}
                  {r.resultNote ? <small className="qv-sub">{r.resultNote}</small> : null}
                </td>
                <td>{r.inspectorName ?? '—'}</td>
                <ExtraCells id={r.id} />
                <td className="row-actions">
                  <div className="qv-buttons">
                    <button type="button" className="btn sm" onClick={() => setSheet(r.id)}>
                      Open
                    </button>
                    {actions.approve ? (
                      <>
                        <button type="button" className="btn sm primary" onClick={() => setSheet(r.id)}>
                          Accept / Reject
                        </button>
                        <button type="button" className="btn sm" onClick={() => setBack(r)}>
                          Return
                        </button>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && !load.loading ? <Empty cols={8}>No sheet is waiting for acceptance.</Empty> : null}
          </tbody>
        </table>
      </div>
      {sheet ? (
        <SheetEditor
          kind="INCOMING"
          id={sheet}
          actions={actions}
          onClose={() => {
            setSheet(null);
            reload();
          }}
          onChanged={reload}
        />
      ) : null}
      {back ? (
        <CommentDialog
          title="Return"
          text={`${back.number} goes back to the inspector as a draft.`}
          label="Add Comment"
          action="Return"
          onClose={() => setBack(null)}
          onSubmit={async (comment) => {
            await qpost(`/inspections/${back.id}/return`, { comment });
            toast(`${back.number} returned.`);
            setBack(null);
            reload();
          }}
        />
      ) : null}
    </>
  );
}

const INNER = new Set(['Pending Acceptance', 'Record Doc. Format']);

export function IncomingQuality({ actions }: { actions: ActionSet }) {
  const tab = useFrame()?.tabName ?? '';
  // the ISIR sheets keep their own permission (qms-supplier); they are offered here to whoever may see them
  const isir = usePagePermissions('qms-supplier').actions;
  const [params, setParams] = useSearchParams();
  const sheet = params.get('sheet') === 'isir' && isir.view ? 'isir' : 'incoming';
  const sub = 'Raw-material inspection sheets. A goods receipt of an item that needs inspection creates the lot; the usage decision releases or blocks the stock.';
  if (!INNER.has(tab))
    return (
      <>
        {isir.view ? (
          <Tabs
            value={sheet}
            onChange={(v) =>
              setParams((p) => {
                const next = new URLSearchParams(p);
                if (v === 'isir') next.set('sheet', v);
                else next.delete('sheet');
                return next;
              })
            }
            tabs={[
              ['incoming', 'Incoming RM Inspection'],
              ['isir', 'Supplier ISIR Report'],
            ]}
          />
        ) : null}
        {sheet === 'isir' ? (
          <>
            <p>
              <Link to="/m/qms-supplier">Supplier scorecards</Link>
            </p>
            <InspectionPageBody
              key="isir"
              kinds={['ISIR']}
              title="Supplier ISIR Report"
              sub="Initial sample inspection reports of supplier parts: dimensions against tolerance, per sample."
              actions={isir}
            />
          </>
        ) : (
          <InspectionPage kinds={['INCOMING']} title="Incoming Quality" sub={sub} actions={actions} />
        )}
      </>
    );
  return (
    <div className="qv-page">
      <PageHead title={`Incoming Quality · ${tab}`} sub={sub} />
      {tab === 'Record Doc. Format' ? <RecordFormats actions={actions} /> : <Queue actions={actions} />}
    </div>
  );
}
