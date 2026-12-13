// Supplier Rating: the monthly supplier evaluation (the same figures Procurement shows) for the Quality department.
import { useEffect, useRef, useState } from 'react';
import { useToast } from '../../../components/Toast';
import { qget, qpost } from '../../../lib/qmsApi';
import { useLoad } from '../../../lib/useLoad';
import type { ActionSet } from '../../../types';
import { Empty, ErrorBox, Pill } from '../../finance/shared';
import { OwnTab } from './NcrDesk';
import { messageOf, monthIso, useSaveSheet } from './shared';

const PAGE = 'qms-supplier-rating';
interface Rating {
  id: string;
  supplierName: string;
  period: string;
  quality: string | null;
  delivery: string | null;
  cost: string | null;
  response: string | null;
  overall: string | null;
  grade: string | null;
  rank: number | null;
  ppm: string | null;
  otifPct: string | null;
  complianceOk: boolean;
  riskFlag: boolean;
}
const score = (v: string | null): string => (v === null || v === '' ? '—' : String(Math.round(Number(v) * 10) / 10));
const HEADS = ['Rank', 'Supplier', 'Month', 'Quality', 'Delivery', 'Cost', 'Response', 'Overall', 'Grade', 'PPM', 'On time in full %'];
const NUMERIC = new Set(['Quality', 'Delivery', 'Cost', 'Response', 'Overall', 'PPM', 'On time in full %']);
const cells = (r: Rating): string[] => [
  r.rank === null ? '—' : String(r.rank),
  r.supplierName,
  r.period,
  score(r.quality),
  score(r.delivery),
  score(r.cost),
  score(r.response),
  score(r.overall),
  r.grade ?? '—',
  score(r.ppm),
  score(r.otifPct),
];

export function SupplierRatingPage({ actions, title, sub }: { actions: ActionSet; title: string; sub: string }) {
  const saveSheet = useSaveSheet();
  const toast = useToast();
  // empty = the latest month that has been rated
  const [period, setPeriod] = useState('');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [tick, setTick] = useState(0);
  const load = useLoad(() => qget<{ rows: Rating[] }>('/supplier-rating', period ? { period } : {}), [period, tick]);
  const rows = (load.data?.rows ?? []).filter((r) => !q || r.supplierName.toLowerCase().includes(q.toLowerCase()));

  const run = (): void => {
    const month = period || monthIso();
    setMsg('');
    qpost<{ evaluated: number }>('/supplier-rating/run', { period: month })
      .then((r) => {
        toast(r.evaluated ? `${r.evaluated} supplier(s) rated for ${month}.` : `No goods were received from any supplier in ${month}.`);
        setPeriod(month);
        setTick((n) => n + 1);
      })
      .catch((e: unknown) => setMsg(messageOf(e)));
  };
  const exportAll = (): void => saveSheet('qms-supplier-rating', 'Supplier Rating', [HEADS, ...rows.map(cells)]);
  const live = useRef(exportAll);
  live.current = exportAll;
  useEffect(() => {
    const onExport = (e: Event): void => {
      const { detail } = e as CustomEvent<{ pageId?: string; handled: boolean }>;
      if (detail.pageId !== PAGE || !actions.export) return;
      detail.handled = true;
      live.current();
    };
    window.addEventListener('v40-export-register', onExport);
    return () => window.removeEventListener('v40-export-register', onExport);
  }, [actions.export]);

  return (
    <div className="qv-page">
      <OwnTab pageId={PAGE} title={title} sub={sub} actions={actions} add={[{ label: '＋ Run Rating', onClick: run }]}>
        <p className="qv-note">
          Score out of 100: Quality 40, Delivery 30, Cost 20, Response 10. A supplier who fails compliance is graded D. Only suppliers
          with goods received in the month are rated.
        </p>
        <div className="toolbar">
          <label htmlFor="sr-month">Month</label>
          <input id="sr-month" type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          <input aria-label="Search supplier" placeholder="Search supplier..." value={q} onChange={(e) => setQ(e.target.value)} />
          {actions.export ? (
            <button type="button" className="btn" disabled={rows.length === 0} onClick={exportAll}>
              Export
            </button>
          ) : null}
          <span className="qv-count">{rows.length} suppliers</span>
        </div>
        <ErrorBox message={msg || load.error} />
        <div className="card table-wrap">
          <table className="register-table plain">
            <thead>
              <tr>
                {HEADS.map((h) => (
                  <th key={h} className={NUMERIC.has(h) ? 'num' : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.riskFlag ? 'row-red' : undefined}>
                  {cells(r).map((v, i) => (
                    <td key={HEADS[i]} className={NUMERIC.has(HEADS[i]!) ? 'num' : undefined}>
                      {HEADS[i] === 'Grade' && r.grade ? <Pill>{v}</Pill> : v}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && !load.loading ? (
                <Empty cols={HEADS.length}>{actions.add ? 'No rating yet. Choose a month and press ＋ Run Rating.' : 'No rating yet for this month.'}</Empty>
              ) : null}
            </tbody>
          </table>
        </div>
      </OwnTab>
    </div>
  );
}
