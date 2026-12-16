// Phase 14 fixed-asset documents: the capitalisation form, the document pop-ups (draft -> approval -> post; the server checks
// every rule) and the income-tax / extra-shift tools of depreciation. The lists are AssetDesk's.
import { useParams } from 'react-router-dom';
import { useExtraFields } from '../../components/ExtraFields';
import { useState } from 'react';
import { useToast } from '../../components/Toast';
import { getSession } from '../../auth/session';
import { toUiMessage } from '../../lib/errors';
import { aget, apatch, apost, aput } from '../../lib/assetApi';
import type { Row } from '../../lib/assetApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { dmy, ErrorBox, inr, Pill } from '../finance/shared';
import {
  Act,
  Dialog,
  FormModal,
  Grid,
  ReasonAct,
  num,
  s,
  todayIso,
  useAccountOptions,
} from './Shared';
import { AssetPick } from './AssetPick';
import { DateField } from '../../ui/components';

const day = (v: unknown) => (v ? dmy(s(v).slice(0, 10)) : '—');

/** The submit / approve / post buttons every asset document shares. */
export function DocButtons({
  base,
  d,
  actions,
  after,
  postLabel,
  cancelQuestion,
  postPath = 'post',
  doneStatus,
}: {
  base: string;
  d: Row;
  actions: ActionSet;
  after: () => void;
  postLabel: string;
  cancelQuestion: string;
  /** the step that finishes the document */
  postPath?: string;
  /** a finished document that can no longer be cancelled */
  doneStatus?: string;
}) {
  const me = getSession().user;
  // maker is not checker; the Super Admin is the one exception, as on the server
  const own = d.createdById === me?.id && me?.role !== 'SUPER_ADMIN' && me?.role !== 'SUPER_USER';
  const ver = Number(d.version);
  const st = s(d.status);
  const ap = s(d.approvalStatus);
  return (
    <>
      {st === 'DRAFT' && ['DRAFT', 'REJECTED'].includes(ap) && actions.submit ? (
        <Act
          label="Send for approval"
          primary
          run={() => apost(`${base}/${s(d.id)}/submit`, {}, ver)}
          done={after}
        />
      ) : null}
      {st === 'DRAFT' && ap === 'PENDING' && actions.approve && own ? (
        <span className="hint">You made this, so another approver has to decide it.</span>
      ) : null}
      {st === 'DRAFT' && ap === 'PENDING' && actions.approve && !own ? (
        <>
          <Act
            label="Approve"
            primary
            run={() => apost(`${base}/${s(d.id)}/approve`, {}, ver)}
            done={after}
          />
          <Act
            label="Reject"
            run={() => apost(`${base}/${s(d.id)}/reject`, {}, ver)}
            done={after}
          />
        </>
      ) : null}
      {st === 'DRAFT' && ap === 'APPROVED' && actions.post ? (
        <Act
          label={postLabel}
          primary
          run={() => apost(`${base}/${s(d.id)}/${postPath}`, {}, ver)}
          done={after}
        />
      ) : null}
      {st !== 'CANCELLED' && st !== doneStatus && actions.cancel ? (
        <ReasonAct
          label="Cancel"
          question={cancelQuestion}
          run={(reason) => apost(`${base}/${s(d.id)}/cancel`, { reason }, ver)}
          done={after}
        />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ capitalisation
interface CostLine {
  component: string;
  amount: string;
  gstAmount: string;
  glSourceAccount: string;
  gstAddedToCost: boolean;
}
const COMPONENTS = [
  { id: 'BASE', label: 'Price' },
  { id: 'FREIGHT', label: 'Freight' },
  { id: 'INSTALLATION', label: 'Installation' },
  { id: 'TESTING', label: 'Testing' },
  { id: 'PROF_FEE', label: 'Professional fees' },
  { id: 'OTHER', label: 'Other' },
];

export function CapForm({
  existing,
  onClose,
  onSaved,
}: {
  /** a draft being changed */
  existing?: Row | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pageId = '' } = useParams();
  const custom = useExtraFields(pageId, existing ? String(existing.id) : undefined, ['Asset']);
  const toast = useToast();
  const accounts = useAccountOptions();
  const [assetId, setAssetId] = useState(s(existing?.assetId));
  const [date, setDate] = useState(existing ? s(existing.capitalisationDate).slice(0, 10) : todayIso());
  const [source, setSource] = useState(existing ? s(existing.source) : 'PURCHASE');
  const [residual, setResidual] = useState(existing?.residualOverridePct ? String(Number(existing.residualOverridePct)) : '');
  const [why, setWhy] = useState(s(existing?.residualJustification));
  const [lines, setLines] = useState<CostLine[]>(() =>
    existing
      ? ((existing.lines as Row[]) ?? []).map((l) => ({
          component: s(l.component),
          amount: s(l.amount),
          gstAmount: Number(l.gstAmount) ? s(l.gstAmount) : '',
          glSourceAccount: s(l.glSourceAccount),
          gstAddedToCost: l.gstAddedToCost === true,
        }))
      : [{ component: 'BASE', amount: '', gstAmount: '', glSourceAccount: '', gstAddedToCost: false }],
  );
  const [msg, setMsg] = useState('');
  const set = (i: number, p: Partial<CostLine>) =>
    setLines((o) => o.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const total = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0);
  return (
    <Dialog
      title={existing ? `Edit ${s(existing.capNo)}` : 'New capitalisation'}
      onClose={onClose}
      error={msg}
      footer={
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            setMsg('');
            if (!assetId) return setMsg('Choose the asset.');
            if (!lines.some((l) => l.amount)) return setMsg('Enter an amount on at least one cost line.');
            if (lines.some((l) => l.amount && !l.glSourceAccount))
              return setMsg('Choose "Paid from / booked against" on every cost line.');
            const body = {
              assetId,
              capitalisationDate: date,
              source,
              ...(residual ? { residualOverridePct: residual } : {}),
              ...(why ? { residualJustification: why } : {}),
              lines: lines
                .filter((l) => l.amount)
                .map((l) => ({
                  component: l.component,
                  amount: l.amount,
                  glSourceAccount: l.glSourceAccount,
                  ...(l.gstAmount ? { gstAmount: l.gstAmount } : {}),
                  gstAddedToCost: l.gstAddedToCost,
                })),
            };
            (existing
              ? apatch(`/assets/capitalisations/${s(existing.id)}`, Number(existing.version), body)
              : apost('/assets/capitalisations', body)
            )
              .then(async () => {
        if (existing) await custom.save(String(existing.id));
                toast('Saved as a draft');
                onSaved();
              })
              .catch((e: unknown) => setMsg(toUiMessage(e)));
          }}
        >
          Save draft
        </button>
      }
    >
      <div className="form-grid">
        <div className="field">
          <label htmlFor="cap-asset">Asset (in capital work in progress) *</label>
          <AssetPick
            id="cap-asset"
            use="capitalise"
            value={assetId}
            onChange={setAssetId}
            {...(existing ? { keep: { id: s(existing.assetId), label: `${s(existing.assetNo)} · ${s(existing.assetName)}` } } : {})}
          />
        </div>
        <div className="field">
          <label htmlFor="cap-date">Available for use from *</label>
          <DateField id="cap-date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="cap-src">Source</label>
          <select id="cap-src" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="PURCHASE">Purchase</option>
            <option value="CWIP">Capital work in progress</option>
            <option value="OPENING_IMPORT">Opening balance</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="cap-res">Residual value % (only if above 5)</label>
          <input
            id="cap-res"
            type="number"
            min={0}
            step="any"
            value={residual}
            onChange={(e) => setResidual(e.target.value)}
          />
        </div>
        {Number(residual) > 5 ? (
          <div className="field x-grid-column-1-n1">
            <label htmlFor="cap-why">Why is the residual above 5 %? *</label>
            <textarea id="cap-why" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
          </div>
        ) : null}
      </div>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Cost</th>
              <th>Amount</th>
              <th>GST on it</th>
              <th>Added to cost?</th>
              <th>Paid from / booked against</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  <select
                    aria-label={`Cost kind ${i + 1}`}
                    value={l.component}
                    onChange={(e) => set(i, { component: e.target.value })}
                  >
                    {COMPONENTS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    aria-label={`Amount ${i + 1}`}
                    type="number"
                    min={0}
                    step="any"
                    value={l.amount}
                    onChange={(e) => set(i, { amount: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label={`GST ${i + 1}`}
                    type="number"
                    min={0}
                    step="any"
                    value={l.gstAmount}
                    onChange={(e) => set(i, { gstAmount: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    aria-label={`GST in cost ${i + 1}`}
                    type="checkbox"
                    checked={l.gstAddedToCost}
                    onChange={(e) => set(i, { gstAddedToCost: e.target.checked })}
                  />
                </td>
                <td>
                  <select
                    aria-label={`Account ${i + 1}`}
                    value={l.glSourceAccount}
                    onChange={(e) => set(i, { glSourceAccount: e.target.value })}
                  >
                    <option value="">— choose —</option>
                    {(accounts.data ?? []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      setLines((o) => (o.length > 1 ? o.filter((_, j) => j !== i) : o))
                    }
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        className="btn"
        onClick={() =>
          setLines((o) => [
            ...o,
            {
              component: 'FREIGHT',
              amount: '',
              gstAmount: '',
              glSourceAccount: '',
              gstAddedToCost: false,
            },
          ])
        }
      >
        + Add cost line
      </button>
      <p>
        Cost before GST: <b>{inr(total)}</b>
      </p>
      {custom.node}
    </Dialog>
  );
}

export function CapView({
  id,
  actions,
  onClose,
  onChanged,
}: {
  id: string;
  actions: ActionSet;
  onClose: () => void;
  onChanged: () => void;
}) {
  const doc = useLoad(() => aget(`/assets/capitalisations/${id}`), [id]);
  const d = doc.data;
  const after = () => {
    doc.reload();
    onChanged();
  };
  return (
    <Dialog
      title={d ? `${s(d.capNo)} · ${s(d.assetName)}` : 'Capitalisation'}
      sub={d ? `${s(d.status)} · approval ${s(d.approvalStatus).toLowerCase()}` : ''}
      onClose={onClose}
      error={doc.error}
      footer={
        d ? (
          <DocButtons
            base="/assets/capitalisations"
            d={d}
            actions={actions}
            after={after}
            postLabel="Post to the ledger"
            cancelQuestion="Why is it cancelled?"
          />
        ) : null
      }
    >
      {d ? (
        <>
          <p>
            Cost <b>{inr(s(d.totalCost))}</b> · from {day(d.capitalisationDate)}
            {d.residualOverridePct
              ? ` · residual ${num(d.residualOverridePct)} % (${s(d.residualJustification)})`
              : ''}
          </p>
          <Grid
            rows={(d.lines as Row[]) ?? []}
            rowKey={(l) => s(l.id)}
            cols={[
              {
                h: 'Cost',
                r: (l) => COMPONENTS.find((c) => c.id === s(l.component))?.label ?? s(l.component),
              },
              { h: 'Amount', r: (l) => inr(s(l.amount)) },
              {
                h: 'GST',
                r: (l) =>
                  Number(l.gstAmount)
                    ? `${inr(s(l.gstAmount))} ${l.gstAddedToCost === true ? '(in cost)' : '(claimed)'}`
                    : '—',
              },
              { h: 'Account', r: (l) => s(l.glSourceAccount) },
            ]}
          />
        </>
      ) : (
        <p>Loading…</p>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------------ depreciation
export function RunView({
  id,
  actions,
  onClose,
  onChanged,
}: {
  id: string;
  actions: ActionSet;
  onClose: () => void;
  onChanged: () => void;
}) {
  const doc = useLoad(() => aget(`/assets/depreciation/runs/${id}`), [id]);
  const d = doc.data;
  const st = s(d?.status);
  const ver = Number(d?.version ?? 0);
  const after = () => {
    doc.reload();
    onChanged();
  };
  const book = s(d?.area) === 'BOOK';
  return (
    <Dialog
      title={d ? `${s(d.runNo)} · ${s(d.period)}` : 'Run'}
      sub={d ? `${book ? 'Book' : 'Income tax'} · ${st}` : ''}
      onClose={onClose}
      error={doc.error}
      footer={
        d ? (
          <>
            {st === 'DRAFT' && actions.post ? (
              <Act
                label={book ? 'Post to the ledger' : 'Confirm'}
                primary
                run={() => apost(`/assets/depreciation/runs/${id}/post`, {}, ver)}
                done={after}
              />
            ) : null}
            {['DRAFT', 'POSTED'].includes(st) && actions.cancel ? (
              <ReasonAct
                label="Reverse"
                question="Why is it reversed?"
                run={(reason) => apost(`/assets/depreciation/runs/${id}/reverse`, { reason }, ver)}
                done={after}
              />
            ) : null}
          </>
        ) : null
      }
    >
      {d ? (
        <>
          <p>
            Total <b>{inr(s(d.totalAmount))}</b>
          </p>
          <Grid
            rows={(d.lines as Row[]) ?? []}
            rowKey={(l) => s(l.id)}
            empty="No asset needs depreciation this period."
            cols={
              book
                ? [
                    { h: 'Asset', r: (l) => `${s(l.assetNo)} · ${s(l.assetName)}` },
                    { h: 'Opening value', r: (l) => inr(s(l.openingValue)) },
                    { h: 'Method', r: (l) => s(l.method) },
                    { h: 'Days', r: (l) => s(l.days) },
                    { h: 'Shift factor', r: (l) => num(l.shiftFactor) },
                    { h: 'Depreciation', r: (l) => inr(s(l.amount)) },
                    { h: 'Closing value', r: (l) => inr(s(l.closingValue)) },
                  ]
                : [
                    { h: 'Block', r: (l) => s(l.blockCode) },
                    { h: 'Opening WDV', r: (l) => inr(s(l.openingValue)) },
                    { h: 'Rate %', r: (l) => num(l.rate) },
                    { h: 'Depreciation', r: (l) => inr(s(l.amount)) },
                    { h: 'Closing WDV', r: (l) => inr(s(l.closingValue)) },
                  ]
            }
          />
        </>
      ) : (
        <p>Loading…</p>
      )}
    </Dialog>
  );
}

export function BlockLedger() {
  const list = useLoad(() => aget<Row[]>('/assets/depreciation/block-ledger'), []);
  return (
    <>
      <ErrorBox message={list.error} />
      <Grid
        rows={list.data ?? []}
        loading={list.loading}
        empty="No tax run yet. Make a New run for the area Income tax."
        rowKey={(r) => s(r.id)}
        cols={[
          { h: 'Year', r: (r) => s(r.fyCode) },
          { h: 'Block', r: (r) => `${s(r.blockCode)} · ${s(r.blockName)}` },
          { h: 'Opening', r: (r) => inr(s(r.openingWdv)) },
          { h: 'Added (180+ days)', r: (r) => inr(s(r.additionsGe180)) },
          { h: 'Added (under 180)', r: (r) => inr(s(r.additionsLt180)) },
          { h: 'Sold', r: (r) => inr(s(r.deletions)) },
          { h: 'Depreciation', r: (r) => inr(s(r.depreciation)) },
          { h: 'Closing', r: (r) => inr(s(r.closingWdv)) },
          {
            h: '',
            r: (r) => (r.needsReview === true ? <Pill tone="pending">To review</Pill> : null),
          },
        ]}
      />
    </>
  );
}

export function ShiftUsage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const [assetId, setAssetId] = useState('');
  const [f, setF] = useState({
    period: todayIso().slice(0, 7),
    singleDays: '',
    doubleDays: '',
    tripleDays: '',
  });
  const [msg, setMsg] = useState('');
  return (
    <>
      <p className="hint">
        Plant and machinery that ran a second or third shift gets +50 % or +100 % depreciation for
        those days (not if the category is marked NESD).
      </p>
      <ErrorBox message={msg} />
      <div className="form-grid">
        <div className="field">
          <label htmlFor="sh-asset">Machine</label>
          <AssetPick id="sh-asset" use="any" value={assetId} onChange={setAssetId} />
        </div>
        <div className="field">
          <label htmlFor="sh-per">Month</label>
          <input
            id="sh-per"
            type="month"
            value={f.period}
            onChange={(e) => setF({ ...f, period: e.target.value })}
          />
        </div>
        {(
          [
            ['singleDays', 'Days on one shift'],
            ['doubleDays', 'Days on two shifts'],
            ['tripleDays', 'Days on three shifts'],
          ] as const
        ).map(([k, label]) => (
          <div className="field" key={k}>
            <label htmlFor={`sh-${k}`}>{label}</label>
            <input
              id={`sh-${k}`}
              type="number"
              min={0}
              max={31}
              value={f[k]}
              onChange={(e) => setF({ ...f, [k]: e.target.value })}
            />
          </div>
        ))}
      </div>
      {actions.edit ? (
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            setMsg('');
            aput('/assets/depreciation/shift-usage', {
              assetId,
              period: f.period,
              singleDays: Number(f.singleDays || 0),
              doubleDays: Number(f.doubleDays || 0),
              tripleDays: Number(f.tripleDays || 0),
            })
              .then(() => toast('Saved'))
              .catch((e: unknown) => setMsg(toUiMessage(e)));
          }}
        >
          Save
        </button>
      ) : null}
    </>
  );
}

export function Rates({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const list = useLoad(() => aget<Row[]>('/assets/it-blocks'), []);
  const [edit, setEdit] = useState(false);
  return (
    <>
      <p className="hint">
        Income-tax rates are seeded only for the four blocks the specification names, marked to
        review. Add the others you use.
      </p>
      <div className="toolbar">
        {actions.edit ? (
          <button type="button" className="btn primary" onClick={() => setEdit(true)}>
            + Add or change a rate
          </button>
        ) : null}
      </div>
      <Grid
        rows={(list.data ?? []).flatMap((b): Row[] =>
          ((b.rates as Row[]) ?? []).map((r) => ({ ...r, blockCode: b.code, blockName: b.name })),
        )}
        loading={list.loading}
        rowKey={(r) => s(r.id)}
        empty="No rates yet."
        cols={[
          { h: 'Block', r: (r) => `${s(r.blockCode)} · ${s(r.blockName)}` },
          { h: 'From', r: (r) => day(r.effectiveFrom) },
          { h: 'Rate %', r: (r) => num(r.ratePct) },
          { h: 'Law', r: (r) => s(r.actRef) },
          {
            h: '',
            r: (r) => (r.needsReview === true ? <Pill tone="pending">To review</Pill> : null),
          },
        ]}
      />
      {edit ? (
        <FormModal
          title="Income-tax block rate"
          fields={[
            { key: 'blockCode', label: 'Block code', required: true },
            { key: 'name', label: 'Block name (for a new block)' },
            { key: 'effectiveFrom', label: 'From', type: 'date', required: true },
            { key: 'ratePct', label: 'Rate %', type: 'number', required: true },
            { key: 'actRef', label: 'Law and section', required: true },
          ]}
          initial={{ effectiveFrom: todayIso(), actRef: 'ITA2025' }}
          onClose={() => setEdit(false)}
          onSubmit={async (v) => {
            await aput('/assets/it-blocks/rates', v);
            toast('Saved');
            setEdit(false);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ disposal
export function DisposalView({
  id,
  actions,
  onClose,
  onChanged,
}: {
  id: string;
  actions: ActionSet;
  onClose: () => void;
  onChanged: () => void;
}) {
  const doc = useLoad(() => aget(`/assets/disposals/${id}`), [id]);
  const d = doc.data;
  const after = () => {
    doc.reload();
    onChanged();
  };
  return (
    <Dialog
      title={d ? `${s(d.dispNo)} · ${s(d.assetName)}` : 'Disposal'}
      sub={d ? `${s(d.method).replace('_', ' ')} · ${s(d.status)}` : ''}
      onClose={onClose}
      error={doc.error}
      footer={
        d ? (
          <DocButtons
            base="/assets/disposals"
            d={d}
            actions={actions}
            after={after}
            postLabel="Post to the ledger"
            cancelQuestion="Why is it cancelled?"
          />
        ) : null
      }
    >
      {d ? (
        <>
          <p>
            Sale value <b>{inr(s(d.saleValue))}</b> + GST <b>{inr(s(d.gstOnSale))}</b> · book value
            at disposal{' '}
            <b>{d.nbvAtDisposal === null ? 'worked out when posted' : inr(s(d.nbvAtDisposal))}</b> ·
            gain or loss <b>{d.gainLoss === null ? '—' : inr(s(d.gainLoss))}</b>
          </p>
          {d.s186Calc !== null && d.s186Calc !== undefined ? (
            <p>
              GST section 18(6): pay the higher of the credit still to be reversed and the tax on
              the sale = <b>{inr(s(d.s186Calc))}</b>. Beyond the tax charged on the sale:{' '}
              <b>{inr(s(d.s186PayableExtra))}</b>. This is shown for your return; nothing is posted
              for it.
            </p>
          ) : null}
        </>
      ) : (
        <p>Loading…</p>
      )}
    </Dialog>
  );
}
