// Phase 9 screens that are more than a header + lines form: Goods Receipt (receive against a PO, QC decision),
// Purchase Invoice (matching traffic lights, payment readiness), Vendor Comparison, Accounts Payable,
// Put-away (phone) and Supplier Evaluation.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { FinV40 } from '../finance/FinV40';
import { useEffect, useState } from 'react';
import { CMP_CFG } from './configs';
import { DocForm, RecordBar } from './DocPage';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { toUiMessage } from '../../lib/errors';
import { lookupWarehouses, listBins, type Ref } from '../../lib/inventoryApi';
import {
  createDoc,
  getDoc,
  getJson,
  listDocs,
  lookupPos,
  lookupSuppliers,
  post,
  verb,
  type Doc,
  type Option,
  type Row,
} from '../../lib/scmApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { dmy, Empty, ErrorBox, inr, inrExact, PageHead, Pill, todayIso } from '../finance/shared';
import { DateField } from '../../ui/components';
import { useFrame } from '../frame/V40TabFrame';
import { V40Body } from './V40Body';
import { NettingButton } from '../finance/Netting';
import '../finance/finance-v40.css';
import { SettleBillsModal } from '../finance/SettleBills';
import { ReasonBox, UndoAllocationsButton } from '../finance/UndoWindows';

const s = (v: unknown): string =>
  v === null || v === undefined
    ? ''
    : typeof v === 'object'
      ? JSON.stringify(v)
      : String(v as string | number | boolean);
const rowsOf = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

// ------------------------------------------------------------------------------------------------ GRN
export function GrnPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const inV40 = Boolean(useFrame());
  const list = useLoad(() => listDocs('/scm/grn', { size: 50 }), []);
  const [receiving, setReceiving] = useState(false);
  const [open, setOpen] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  return (
    <>
      <PageHead
        title="Goods Receipt / GRN"
        sub="Receive goods against an approved purchase order. Items that need inspection wait in Quality Inspection."
      >
        {actions.add ? (
          <button type="button" className="btn primary" onClick={() => setReceiving(true)}>
            ＋ Receive against PO
          </button>
        ) : null}
      </PageHead>
      <ErrorBox message={error || list.error} />
      {inV40 ? (
        <V40Body
          pageId="scm-grn"
          actions={actions}
          reloadKey={list.data}
          onView={(id) =>
            void getDoc('/scm/grn', id)
              .then(setOpen)
              .catch((e: unknown) => setError(toUiMessage(e)))
          }
          onChanged={list.reload}
        />
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Receipt</th>
                <th>PO</th>
                <th>Supplier</th>
                <th>Date</th>
                <th>Value</th>
                <th>Inspection</th>
                <th>Status</th>
              <ExtraHead />
              </tr>
            </thead>
            <tbody>
              {(list.data?.rows ?? []).length === 0 && !list.loading ? (
                <Empty cols={7}>No receipts yet. Click ＋ Receive against PO.</Empty>
              ) : null}
              {(list.data?.rows ?? []).map((g) => (
                <tr key={g.id}>
                  <td>
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        void getDoc('/scm/grn', g.id)
                          .then(setOpen)
                          .catch((e: unknown) => setError(toUiMessage(e)))
                      }
                    >
                      {s(g.number)}
                    </button>
                  </td>
                  <td>{s(g.poNo)}</td>
                  <td>{s(g.supplierName)}</td>
                  <td>{dmy(s(g.receiptDate))}</td>
                  <td>{inr(s(g.totalValue))}</td>
                  <td>{s(g.qcStatus)}</td>
                  <td>
                    <Pill>{g.status}</Pill>
                  </td>
                  <ExtraCells id={g.id} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {receiving ? (
        <ReceiveForm
          onClose={() => setReceiving(false)}
          onSaved={(g, msg) => {
            setReceiving(false);
            toast(msg);
            setOpen(g);
            list.reload();
          }}
        />
      ) : null}
      {open ? (
        <GrnDetail
          grn={open}
          actions={actions}
          onClose={() => setOpen(null)}
          onChanged={(g, msg) => {
            setOpen(g);
            toast(msg);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

function ReceiveForm({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (g: Doc, msg: string) => void;
}) {
  const pos = useLoad<Option[]>(() => lookupPos(), []);
  const whs = useLoad<Ref[]>(() => lookupWarehouses(), []);
  const [poId, setPoId] = useState('');
  const [wh, setWh] = useState('');
  const [lines, setLines] = useState<
    {
      poLineId: string;
      label: string;
      open: string;
      qty: string;
      batches: string;
      expiry: string;
      serials: string;
      tracked: string;
    }[]
  >([]);
  const [freight, setFreight] = useState('');
  const [msg, setMsg] = useState('');
  async function pick(id: string) {
    setPoId(id);
    setLines([]);
    if (!id) return;
    try {
      const r = await getJson<{ warehouseId: string | null; lines: Row[] }>(
        `/scm/grn/from-po/${id}`,
      );
      if (r.warehouseId) setWh(r.warehouseId);
      setLines(
        r.lines.map((l) => ({
          poLineId: s(l.id),
          label: `${s(l.itemCode)} · ${s(l.itemName)} (${s(l.uom)})`,
          open: s(l.openQty),
          qty: s(l.openQty),
          batches: '',
          expiry: '',
          serials: '',
          tracked: l.batchTracked === true ? 'batch' : l.serialTracked === true ? 'serial' : '',
        })),
      );
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  async function save() {
    setMsg('');
    try {
      const body = {
        poId,
        warehouseId: wh,
        lines: lines
          .filter((l) => Number(l.qty) > 0)
          .map((l) => ({
            poLineId: l.poLineId,
            receivedQty: l.qty,
            ...(l.tracked === 'batch'
              ? {
                  // "BATCH1:50, BATCH2:50"
                  batches: l.batches
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean)
                    .map((x) => ({
                      batchNo: x.split(':')[0] ?? '',
                      qty: x.split(':')[1] ?? l.qty,
                      ...(l.expiry ? { expiryDate: l.expiry } : {}),
                    })),
                }
              : {}),
            ...(l.tracked === 'serial'
              ? {
                  serialNos: l.serials
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                }
              : {}),
          })),
        ...(Number(freight) > 0 ? { charges: [{ chargeType: 'FREIGHT', amount: freight }] } : {}),
      };
      const g = await createDoc('/scm/grn', body);
      await verb('/scm/grn', g.id, 'submit', {}, g.version);
      const done = await getDoc('/scm/grn', g.id);
      const hold = rowsOf(done.lines).filter((l) => l.qcRequired === true).length;
      onSaved(done, hold ? `Stock in QC hold: ${hold} lines` : `Receipt ${s(done.number)} saved`);
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  return (
    <Modal
      title="Receive against PO"
      sub="Pick the purchase order, then type what arrived."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!poId || !wh || lines.length === 0}
            onClick={() => void save()}
          >
            Save and submit
          </button>
        </>
      }
    >
      <ErrorBox message={msg} />
      <div className="form-grid">
        <div className="field">
          <label htmlFor="po">Purchase order *</label>
          <select id="po" value={poId} onChange={(e) => void pick(e.target.value)}>
            <option value="">Choose…</option>
            {(pos.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="wh">Warehouse *</label>
          <select id="wh" value={wh} onChange={(e) => setWh(e.target.value)}>
            <option value="">Choose…</option>
            {(whs.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="fr">Freight to add to stock cost</label>
          <input
            id="fr"
            type="number"
            value={freight}
            onChange={(e) => setFreight(e.target.value)}
          />
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Still to receive</th>
              <th>Received now</th>
              <th>Batch / serial numbers</th>
              <th>Expiry date (batch items)</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.poLineId}>
                <td>{l.label}</td>
                <td>{l.open}</td>
                <td>
                  <input
                    aria-label={`Received ${l.label}`}
                    type="number"
                    value={l.qty}
                    onChange={(e) =>
                      setLines((ls) =>
                        ls.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)),
                      )
                    }
                  />
                </td>
                <td>
                  {l.tracked === 'batch' ? (
                    <input
                      aria-label={`Batches ${l.label}`}
                      placeholder="BATCH1:50, BATCH2:50"
                      value={l.batches}
                      onChange={(e) =>
                        setLines((ls) =>
                          ls.map((x, j) => (j === i ? { ...x, batches: e.target.value } : x)),
                        )
                      }
                    />
                  ) : l.tracked === 'serial' ? (
                    <input
                      aria-label={`Serial numbers ${l.label}`}
                      placeholder="SN1, SN2, SN3"
                      value={l.serials}
                      onChange={(e) =>
                        setLines((ls) =>
                          ls.map((x, j) => (j === i ? { ...x, serials: e.target.value } : x)),
                        )
                      }
                    />
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  {l.tracked === 'batch' ? (
                    <input
                      aria-label={`Expiry date ${l.label}`}
                      type="date"
                      value={l.expiry}
                      onChange={(e) =>
                        setLines((ls) =>
                          ls.map((x, j) => (j === i ? { ...x, expiry: e.target.value } : x)),
                        )
                      }
                    />
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function GrnDetail({
  grn,
  actions,
  onClose,
  onChanged,
}: {
  grn: Doc;
  actions: ActionSet;
  onClose: () => void;
  onChanged: (g: Doc, msg: string) => void;
}) {
  const [msg, setMsg] = useState('');
  const [reason, setReason] = useState('');
  const [dec, setDec] = useState<Record<string, { a: string; r: string }>>({});
  const lines = rowsOf(grn.lines);
  async function run(fn: () => Promise<unknown>, text: string) {
    setMsg('');
    try {
      await fn();
      onChanged(await getDoc('/scm/grn', grn.id), text);
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  return (
    <Modal
      title={`Goods receipt ${s(grn.number)}`}
      sub={`${s(grn.supplierName)} · PO ${s(grn.poNo)}`}
      onClose={onClose}
      footer={
        <>
          {grn.status === 'Draft' && actions.submit ? (
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                void run(() => verb('/scm/grn', grn.id, 'submit', {}, grn.version), 'Submitted')
              }
            >
              Submit
            </button>
          ) : null}
          {grn.status === 'Approved' && actions.post ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => void run(() => verb('/scm/grn', grn.id, 'post'), 'Posted')}
            >
              Post
            </button>
          ) : null}
          {grn.status === 'Posted' && actions.cancel ? (
            <button
              type="button"
              className="btn danger"
              disabled={reason.trim().length < 5}
              title={reason.trim().length < 5 ? 'Type a reason first' : undefined}
              onClick={() =>
                void run(() => verb('/scm/grn', grn.id, 'cancel', { reason }), 'Cancelled')
              }
            >
              Cancel receipt
            </button>
          ) : null}
        </>
      }
    >
      <ErrorBox message={msg} />
      <p>
        <Pill>{grn.status}</Pill> Inspection: {s(grn.qcStatus)} · Put-away: {s(grn.putawayStatus)}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Received</th>
              <th>Accepted</th>
              <th>Rejected</th>
              <th>Unit cost</th>
              <th>Inspection</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const d = dec[s(l.id)] ?? { a: s(l.receivedQty), r: '0' };
              const pending = grn.status === 'Posted' && l.qcState === 'PENDING';
              return (
                <tr key={s(l.id)}>
                  <td>{s(l.lineNo)}</td>
                  <td>{s(l.receivedQty)}</td>
                  <td>{s(l.acceptedQty)}</td>
                  <td>{s(l.rejectedQty)}</td>
                  <td>{s(l.unitCost)}</td>
                  <td>{s(l.qcState)}</td>
                  <td>
                    {pending && actions.approve ? (
                      <span className="row-gap">
                        <input
                          aria-label="Accepted quantity"
                          type="number"
                          value={d.a}
                          onChange={(e) =>
                            setDec({ ...dec, [s(l.id)]: { ...d, a: e.target.value } })
                          }
                        />
                        <input
                          aria-label="Rejected quantity"
                          type="number"
                          value={d.r}
                          onChange={(e) =>
                            setDec({ ...dec, [s(l.id)]: { ...d, r: e.target.value } })
                          }
                        />
                        <button
                          type="button"
                          className="btn sm primary"
                          onClick={() =>
                            void run(
                              () =>
                                post(`/scm/grn/lines/${s(l.id)}/qc-decision`, {
                                  acceptedQty: d.a,
                                  rejectedQty: d.r,
                                  rejectReason:
                                    Number(d.r) > 0 ? 'Rejected at inspection' : undefined,
                                }),
                              'Inspection decision saved',
                            )
                          }
                        >
                          Decide
                        </button>
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {grn.status === 'Posted' ? (
        <div className="field">
          <label htmlFor="gr">Reason (to cancel)</label>
          <input id="gr" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ purchase invoice
export function InvoicePage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const inV40 = Boolean(useFrame());
  const list = useLoad(() => listDocs('/scm/purchaseinvoice', { size: 50 }), []);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  return (
    <>
      <PageHead
        title="Purchase Invoice"
        sub="Enter the supplier's invoice against a goods receipt. Quantity, rate and tax are matched before it can be approved."
      >
        {actions.add ? (
          <button type="button" className="btn primary" onClick={() => setCreating(true)}>
            ＋ New Purchase Invoice
          </button>
        ) : null}
      </PageHead>
      <ErrorBox message={error || list.error} />
      {inV40 ? (
        <V40Body
          pageId="scm-purchaseinvoice"
          actions={actions}
          reloadKey={list.data}
          onView={(id) =>
            void getDoc('/scm/purchaseinvoice', id)
              .then(setOpen)
              .catch((e: unknown) => setError(toUiMessage(e)))
          }
          onChanged={list.reload}
        />
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Our no.</th>
                <th>Supplier invoice</th>
                <th>Supplier</th>
                <th>Date</th>
                <th>Net payable</th>
                <th>Matching</th>
                <th>Status</th>
              <ExtraHead />
              </tr>
            </thead>
            <tbody>
              {(list.data?.rows ?? []).length === 0 && !list.loading ? (
                <Empty cols={7}>No invoices yet.</Empty>
              ) : null}
              {(list.data?.rows ?? []).map((i) => (
                <tr key={i.id}>
                  <td>
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        void getDoc('/scm/purchaseinvoice', i.id)
                          .then(setOpen)
                          .catch((e: unknown) => setError(toUiMessage(e)))
                      }
                    >
                      {s(i.number)}
                    </button>
                  </td>
                  <td>{s(i.vendorInvoiceNo)}</td>
                  <td>{s(i.supplierName)}</td>
                  <td>{dmy(s(i.invoiceDate))}</td>
                  <td>{inr(s(i.netPayable))}</td>
                  <td>
                    <Pill
                      tone={
                        i.matchState === 'ON_HOLD'
                          ? 'rejected'
                          : i.matchState === 'OVERRIDDEN'
                            ? 'pending-approval'
                            : 'approved'
                      }
                    >
                      {s(i.matchState)}
                    </Pill>
                  </td>
                  <td>
                    <Pill>{i.status}</Pill>
                  </td>
                  <ExtraCells id={i.id} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating ? (
        <InvoiceForm
          onClose={() => setCreating(false)}
          onSaved={(d) => {
            setCreating(false);
            toast(d.directSaveError ? `${s(d.number)}: ${s(d.directSaveError)}` : `Saved ${s(d.number)}`);
            setOpen(d);
            list.reload();
          }}
        />
      ) : null}
      {open ? (
        <InvoiceDetail
          inv={open}
          actions={actions}
          onClose={() => setOpen(null)}
          onChanged={(d, msg) => {
            setOpen(d);
            toast(msg);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

function InvoiceForm({ onClose, onSaved }: { onClose: () => void; onSaved: (d: Doc) => void }) {
  const sups = useLoad<Option[]>(() => lookupSuppliers(), []);
  const grns = useLoad(() => listDocs('/scm/grn', { status: 'Posted', size: 100 }), []);
  const [supplierId, setSupplierId] = useState('');
  const [grnId, setGrnId] = useState('');
  // Supplier PO comes from the goods receipt; Customer PO is filled from that order and may be changed
  const [poNumber, setPoNumber] = useState('');
  const [salesOrderId, setSalesOrderId] = useState('');
  const customerPos = useLoad(() => getJson<Row[]>('/scm/customer-pos').catch(() => [] as Row[]), []);
  const [no, setNo] = useState('');
  const [date, setDate] = useState(todayIst());
  const [lines, setLines] = useState<
    { grnLineId: string; label: string; qty: string; rate: string; gstPct: string }[]
  >([]);
  const [msg, setMsg] = useState('');
  async function pick(id: string) {
    setGrnId(id);
    setLines([]);
    if (!id) return;
    try {
      const r = await getJson<{ supplierId: string; poNumber?: string | null; salesOrderId?: string | null; lines: Row[] }>(
        `/scm/purchaseinvoice/from-grn/${id}`,
      );
      setSupplierId(r.supplierId);
      setPoNumber(r.poNumber ?? '');
      setSalesOrderId(r.salesOrderId ?? '');
      setLines(
        r.lines.map((l) => ({
          grnLineId: s(l.grnLineId),
          label: `${s(l.itemCode)} · ${s(l.itemName)}`,
          qty: s(l.qty),
          rate: s(l.rate),
          gstPct: s(l.gstPct),
        })),
      );
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  async function save() {
    setMsg('');
    try {
      onSaved(
        await createDoc('/scm/purchaseinvoice', {
          supplierId,
          vendorInvoiceNo: no,
          invoiceDate: date,
          ...(salesOrderId ? { salesOrderId } : {}),
          lines: lines.map((l) => ({
            grnLineId: l.grnLineId,
            qty: l.qty,
            rate: l.rate,
            gstPct: l.gstPct,
          })),
        }),
      );
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  return (
    <Modal
      title="New Purchase Invoice"
      sub="Pick the goods receipt it is for; the lines come pre-filled."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!supplierId || !no || lines.length === 0}
            onClick={() => void save()}
          >
            Save
          </button>
        </>
      }
    >
      <ErrorBox message={msg} />
      <div className="form-grid">
        <div className="field">
          <label htmlFor="g">Goods receipt *</label>
          <select id="g" value={grnId} onChange={(e) => void pick(e.target.value)}>
            <option value="">Choose…</option>
            {(grns.data?.rows ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {s(g.number)} · {s(g.supplierName)}
                {s(g.qcStatus) ? ` · Inspection: ${s(g.qcStatus)}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Supplier</label>
          <select value={supplierId} disabled>
            {(sups.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="spo">Supplier PO</label>
          <input id="spo" value={poNumber} readOnly placeholder="From the goods receipt" />
        </div>
        <div className="field">
          <label htmlFor="cpo">Customer PO</label>
          <select id="cpo" value={salesOrderId} onChange={(e) => setSalesOrderId(e.target.value)}>
            <option value="">None</option>
            {(Array.isArray(customerPos.data) ? customerPos.data : []).map((o) => (
              <option key={s(o.id)} value={s(o.id)}>
                {[s(o.customerPoNo), s(o.number), s(o.customerName)].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="n">Supplier invoice number *</label>
          <input id="n" value={no} onChange={(e) => setNo(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="d">Invoice date *</label>
          <DateField id="d" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Billed qty</th>
              <th>Rate</th>
              <th>GST %</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.grnLineId}>
                <td>{l.label}</td>
                {(['qty', 'rate', 'gstPct'] as const).map((k) => (
                  <td key={k}>
                    <input
                      aria-label={`${k} ${l.label}`}
                      type="number"
                      value={l[k]}
                      onChange={(e) =>
                        setLines((ls) =>
                          ls.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)),
                        )
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

const todayIst = todayIso;

function InvoiceDetail({
  inv,
  actions,
  onClose,
  onChanged,
}: {
  inv: Doc;
  actions: ActionSet;
  onClose: () => void;
  onChanged: (d: Doc, msg: string) => void;
}) {
  const [tab, setTab] = useState<'match' | 'pay'>('match');
  const [msg, setMsg] = useState('');
  const [reason, setReason] = useState('');
  const lines = rowsOf(inv.lines);
  const exceptions = rowsOf(inv.exceptions);
  const ready = (inv.readiness ?? {}) as Row;
  async function run(fn: () => Promise<unknown>, text: string) {
    setMsg('');
    try {
      await fn();
      onChanged(await getDoc('/scm/purchaseinvoice', inv.id), text);
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  return (
    <Modal
      title={`Purchase invoice ${s(inv.number)}`}
      sub={[
        s(inv.supplierName),
        s(inv.vendorInvoiceNo),
        // the customer's order is the reference people trace by; the supplier's PO follows for the matching
        s(inv.salesOrderNo) ? `Customer PO ${s(inv.customerPoNo) || s(inv.salesOrderNo)}` : '',
        s(inv.poNumber) ? `Supplier PO ${s(inv.poNumber)}` : '',
      ]
        .filter(Boolean)
        .join(' · ')}
      onClose={onClose}
      footer={
        <>
          {(inv.status === 'Draft' || inv.status === 'Rejected') && actions.submit ? (
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                void run(
                  () => verb('/scm/purchaseinvoice', inv.id, 'submit', {}, inv.version),
                  'Submitted',
                )
              }
            >
              Submit
            </button>
          ) : null}
          {inv.status === 'Approved' && actions.post ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => void run(() => verb('/scm/purchaseinvoice', inv.id, 'post'), 'Posted')}
            >
              Post
            </button>
          ) : null}
          {inv.status === 'Posted' && actions.cancel ? (
            <button
              type="button"
              className="btn danger"
              disabled={reason.trim().length < 5}
              title={reason.trim().length < 5 ? 'Type a reason first' : undefined}
              onClick={() =>
                void run(
                  () => verb('/scm/purchaseinvoice', inv.id, 'cancel', { reason }),
                  'Cancelled',
                )
              }
            >
              Cancel invoice
            </button>
          ) : null}
        </>
      }
    >
      <ErrorBox message={msg} />
      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'match'}
          className={tab === 'match' ? 'tab active' : 'tab'}
          onClick={() => setTab('match')}
        >
          PO-GRN Matching
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pay'}
          className={tab === 'pay' ? 'tab active' : 'tab'}
          onClick={() => setTab('pay')}
        >
          Payment Readiness
        </button>
      </div>
      {tab === 'match' ? (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Billed</th>
                  <th>Rate</th>
                  <th>Matched value</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const ex = exceptions.filter((e) => e.lineId === l.id);
                  const tone =
                    l.matchStatus === 'OK'
                      ? 'approved'
                      : l.matchStatus === 'OVERRIDDEN'
                        ? 'pending-approval'
                        : 'rejected';
                  return (
                    <tr key={s(l.id)}>
                      <td>{s(l.lineNo)}</td>
                      <td>{s(l.qty)}</td>
                      <td>{s(l.rate)}</td>
                      <td>{inr(s(l.matchedValue))}</td>
                      <td>
                        <Pill tone={tone}>
                          {l.matchStatus === 'OK' ? 'Matched' : s(l.matchStatus)}
                        </Pill>
                        {ex.map((e) => (
                          <div key={s(e.id)}>
                            {s(e.message)}
                            {e.state === 'OPEN' && actions.approve ? (
                              <button
                                type="button"
                                className="btn sm"
                                disabled={reason.trim().length < 5}
                                title={reason.trim().length < 5 ? 'Type a reason first' : undefined}
                                onClick={() =>
                                  void run(
                                    () =>
                                      verb(
                                        '/scm/purchaseinvoice',
                                        inv.id,
                                        `exceptions/${s(e.id)}/override`,
                                        { reason },
                                      ),
                                    'Override saved',
                                  )
                                }
                              >
                                Override
                              </button>
                            ) : null}
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="field">
            <label htmlFor="rs">Reason (to override or cancel)</label>
            <input id="rs" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </>
      ) : (
        <dl className="kv">
          <div>
            <dt>Due date</dt>
            <dd>{dmy(s(ready.dueDate))}</dd>
          </div>
          <div>
            <dt>MSME legal due date</dt>
            <dd>{dmy(s(ready.msmeDueDate))}</dd>
          </div>
          <div>
            <dt>TDS</dt>
            <dd>{inr(s(ready.tdsAmount))}</dd>
          </div>
          <div>
            <dt>Net payable</dt>
            <dd>{inr(s(ready.netPayable))}</dd>
          </div>
          <div>
            <dt>Outstanding</dt>
            <dd>{inr(s(ready.outstanding))}</dd>
          </div>
          <div>
            <dt>ITC-180 countdown</dt>
            <dd>{s(inv.itc180DaysLeft)} days left</dd>
          </div>
          <div>
            <dt>GSTR-2B</dt>
            <dd>{s(inv.gstr2bStatus)}</dd>
          </div>
        </dl>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ comparison
export function ComparisonPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const inV40 = Boolean(useFrame());
  const list = useLoad(() => listDocs('/scm/comparison', { size: 50 }), []);
  const rfqs = useLoad(() => listDocs('/scm/rfq', { size: 100 }), []);
  const [rfqId, setRfqId] = useState('');
  const [open, setOpen] = useState<Doc | null>(null);
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState<Doc | null>(null);
  /** the quotation waiting for the reason of an award that is not the first rank */
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const quotes = rowsOf(open?.quotes ?? open?.lines);
  const references = rowsOf(open?.references);
  const partial = quotes.some((q) => Number(q.coveredLines) < Number(q.rfqLines));
  const award = (quoteId: string, why?: string): void => {
    if (!open) return;
    void run(() => verb('/scm/comparison', open.id, 'award', { quoteId, ...(why ? { reason: why } : {}) }), 'Awarded', open.id);
  };
  const create = async (): Promise<void> => {
    setMsg('');
    try {
      const made = await createDoc('/scm/comparison', { rfqId });
      setOpen(await getDoc('/scm/comparison', made.id));
      toast('Comparison created');
      list.reload();
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  };
  // the top bar's "+ Add New": a comparison is made from an RFQ chosen on this page
  useEffect(() => {
    const onAdd = (e: Event): void => {
      const { detail } = e as CustomEvent<{ pageId?: string; handled: boolean }>;
      if (detail.pageId !== 'scm-comparison') return;
      detail.handled = true;
      if (!actions.add) toast('You cannot add comparisons.');
      else if (rfqId) void create();
      else {
        toast('Choose an RFQ in the list on this page, then press Compare quotes.');
        document.querySelector<HTMLSelectElement>('select[aria-label="RFQ"]')?.focus();
      }
    };
    window.addEventListener('v40-add-record', onAdd);
    return () => window.removeEventListener('v40-add-record', onAdd);
  });
  async function run(fn: () => Promise<unknown>, text: string, id?: string) {
    setMsg('');
    try {
      await fn();
      if (id) setOpen(await getDoc('/scm/comparison', id));
      toast(text);
      list.reload();
    } catch (e) {
      setMsg(toUiMessage(e));
    }
  }
  return (
    <>
      <PageHead
        title="Vendor Comparison"
        sub="Compare the current quotes of an RFQ on price, delivery time and quality, then award one."
      />
      <ErrorBox message={msg || list.error} />
      {actions.add ? (
        <div className="toolbar">
          <select aria-label="RFQ" value={rfqId} onChange={(e) => setRfqId(e.target.value)}>
            <option value="">Choose an RFQ…</option>
            {(rfqs.data?.rows ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {s(r.number)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn primary"
            disabled={!rfqId}
            onClick={() => void create()}
          >
            ＋ Compare quotes
          </button>
        </div>
      ) : null}
      {inV40 ? (
        <V40Body
          pageId="scm-comparison"
          actions={actions}
          reloadKey={list.data}
          onView={(id) =>
            void getDoc('/scm/comparison', id)
              .then(setOpen)
              .catch((e: unknown) => setMsg(toUiMessage(e)))
          }
          onChanged={list.reload}
        />
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Number</th>
                <th>Created</th>
                <th>Awarded</th>
                <th>Status</th>
              <ExtraHead />
              </tr>
            </thead>
            <tbody>
              {(list.data?.rows ?? []).length === 0 && !list.loading ? (
                <Empty cols={4}>No comparisons yet.</Empty>
              ) : null}
              {(list.data?.rows ?? []).map((c) => (
                <tr key={c.id}>
                  <td>
                    <button
                      type="button"
                      className="link"
                      onClick={() => void getDoc('/scm/comparison', c.id).then(setOpen)}
                    >
                      {s(c.number)}
                    </button>
                  </td>
                  <td>{dmy(s(c.createdAt))}</td>
                  <td>{c.lockedAt ? 'Yes' : 'No'}</td>
                  <td>
                    <Pill>{c.status}</Pill>
                  </td>
                  <ExtraCells id={c.id} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open ? (
        <Modal
          title={`Comparison ${s(open.number)}`}
          size="lg"
          onClose={() => setOpen(null)}
          footer={
            <>
              <RecordBar doc={open} canEdit={actions.edit} pageId="scm-comparison" />
              {(open.status === 'Draft' || open.status === 'Rejected') && actions.edit ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEditing(open);
                    setOpen(null);
                  }}
                >
                  Edit details
                </button>
              ) : null}
              {open.status === 'Draft' && actions.submit ? (
                <button
                  type="button"
                  className="btn primary"
                  disabled={quotes.length === 0}
                  title={quotes.length === 0 ? 'Enter the quotations of this RFQ first.' : undefined}
                  onClick={() =>
                    void run(
                      () => verb('/scm/comparison', open.id, 'submit', {}, open.version),
                      'Submitted',
                      open.id,
                    )
                  }
                >
                  Submit
                </button>
              ) : null}
            </>
          }
        >
          <ErrorBox message={msg} />
          <p>
            <Pill>{open.status}</Pill>
          </p>
          {references.length > 0 ? (
            <dl className="kv">
              {references.map((r) => (
                <div key={s(r.label)}>
                  <dt>{s(r.label)}</dt>
                  <dd>{r.fmt === 'inr' ? inr(s(r.value)) : s(r.value)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <div className="table-wrap">
            <table className="cmp-quotes">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Supplier / Quote No</th>
                  <th>Items covered</th>
                  <th className="num">Total landed (before tax)</th>
                  <th className="num">Lead days</th>
                  <th className="num">Price / Lead / Quality score</th>
                  <th className="num">Total score</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {quotes.length === 0 ? (
                  <Empty cols={8}>
                    No quotation to compare yet for this RFQ. Enter the suppliers’ prices under Vendor Quotations, then open this sheet again.
                  </Empty>
                ) : null}
                {quotes.map((e) => (
                  <tr key={s(e.quoteId)}>
                    <td>{s(e.rank) || 'Not eligible'}</td>
                    <td>
                      {s(e.supplierName) || '—'}
                      <small className="muted">{s(e.quoteNumber)}</small>
                    </td>
                    <td>
                      {Number(e.rfqLines) > 0 ? `${s(e.coveredLines)} of ${s(e.rfqLines)}` : '—'}
                      {Number(e.coveredLines) < Number(e.rfqLines) ? <span className="field-error"> Incomplete</span> : null}
                    </td>
                    <td className="num">{inr(s(e.totalLanded))}</td>
                    <td className="num">{s(e.leadDays) || '—'}</td>
                    <td className="num">{[e.priceScore, e.leadScore, e.qualityScore].map(score).join(' / ')}</td>
                    <td className="num">{score(e.totalScore)}</td>
                    <td>
                      {open.status === 'Approved' && !open.lockedAt && actions.approve && e.rank ? (
                        <button
                          type="button"
                          className="btn sm primary"
                          onClick={() => {
                            if (Number(e.rank) === 1) return award(s(e.quoteId));
                            setReason('');
                            setReasonFor(s(e.quoteId));
                          }}
                        >
                          Award
                        </button>
                      ) : null}
                      {open.awardedQuoteId === e.quoteId ? <Pill>Awarded</Pill> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {partial ? (
            <p className="notice" role="note">
              An incomplete quotation does not cover every item and quantity of the RFQ, so its total can look lower. Check it before awarding.
            </p>
          ) : null}
          {reasonFor ? (
            <div className="field">
              <label htmlFor="award-reason">Why this quotation and not the first rank? *</label>
              <input id="award-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="actions">
                <button type="button" className="btn sm" onClick={() => setReasonFor(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={reason.trim().length < 5}
                  title={reason.trim().length < 5 ? 'Type a reason of at least 5 letters first' : undefined}
                  onClick={() => {
                    award(reasonFor, reason.trim());
                    setReasonFor(null);
                  }}
                >
                  Award with this reason
                </button>
              </div>
            </div>
          ) : null}
          {open.lockedAt ? (
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                void run(
                  () => post(`/scm/po/from-comparison/${open.id}`, {}),
                  'Purchase order created',
                )
              }
            >
              Create purchase order
            </button>
          ) : null}
        </Modal>
      ) : null}
      {editing ? (
        <DocForm
          cfg={CMP_CFG}
          doc={editing}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            setEditing(null);
            setOpen(d);
            toast(`Saved ${s(d.number)}`);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

/** A score with two decimals; a quotation that is not eligible has none. */
const score = (v: unknown): string => (v === null || v === undefined || v === '' ? '—' : Number(v).toFixed(2));

// ------------------------------------------------------------------------------------------------ AP
export function ApPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const [tab, setTab] = useState<'pay' | 'age' | 'due' | 'prop'>('pay');
  const pay = useLoad(() => getJson<{ rows: Row[]; suppliers: Row[] }>('/fin/ap/payables'), []);
  const age = useLoad(
    () => getJson<{ totals: Row; total: string; suppliers: Row[] }>('/fin/ap/ageing'),
    [],
  );
  const due = useLoad(() => getJson<Row[]>('/fin/ap/due-schedule'), []);
  const props = useLoad(() => listDocs('/fin/ap/payments', { size: 50 }), []);
  const [till, setTill] = useState(todayIso());
  const [msg, setMsg] = useState('');
  const [proposing, setProposing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [listing, setListing] = useState(false);
  return (
    <>
      <PageHead
        title="Accounts Payable"
        sub="What we owe suppliers: payables, ageing, due calendar and payment proposals."
      >
        <NettingButton />
        <UndoAllocationsButton
          side="PAYABLE"
          onChanged={() => {
            props.reload();
            pay.reload();
          }}
        />
        {actions.add ? (
          <button type="button" className="btn" onClick={() => setPaying(true)}>
            Pay chosen bills
          </button>
        ) : null}
        <button type="button" className="btn" onClick={() => setListing(true)}>
          Payment proposals
        </button>
        {listing ? (
          <ProposalsModal
            actions={actions}
            onClose={() => setListing(false)}
            onChanged={() => {
              props.reload();
              pay.reload();
            }}
          />
        ) : null}
        {paying ? (
          <SettleBillsModal
            side="SUPPLIER"
            onClose={() => setPaying(false)}
            onDone={(m) => {
              setPaying(false);
              toast(m);
              pay.reload();
              props.reload();
            }}
          />
        ) : null}
        {actions.add ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setMsg('');
              setProposing(true);
            }}
          >
            ＋ New Payment Proposal
          </button>
        ) : null}
        {proposing ? (
          <Modal
            title="New Payment Proposal"
            sub="Puts every unpaid supplier invoice due by this date into one proposal. It is saved as a draft to submit for approval."
            size="sm"
            onClose={() => setProposing(false)}
            footer={
              <>
                <button type="button" className="btn" onClick={() => setProposing(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setProposing(false);
                    post('/fin/ap/proposals', { dueTill: till })
                      .then(() => {
                        toast('Payment proposal created. Open "Payment proposals" to submit it for approval.');
                        props.reload();
                      })
                      .catch((e: unknown) => toast(toUiMessage(e)));
                  }}
                >
                  Create proposal
                </button>
              </>
            }
          >
            <div className="field">
              <label htmlFor="ap-till">Invoices due till</label>
              <DateField id="ap-till" value={till} onChange={(e) => setTill(e.target.value)} />
            </div>
          </Modal>
        ) : null}
        <DateField aria-label="Invoices due till" title="Invoices due till" value={till} onChange={(e) => setTill(e.target.value)} />
      </PageHead>
      <FinV40
        pageId="fin-ap"
        actions={actions}
        fallback={
          <>
            <ErrorBox message={msg} />
            <div className="tabs" role="tablist">
              {(
                [
                  ['pay', 'Payables'],
                  ['age', 'Ageing'],
                  ['due', 'Due calendar'],
                  ['prop', 'Payments'],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={tab === k}
                  className={tab === k ? 'tab active' : 'tab'}
                  onClick={() => setTab(k)}
                >
                  {l}
                </button>
              ))}
            </div>
            {tab === 'pay' ? (
              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      <th>Invoice</th>
                      <th>Due</th>
                      <th>MSME due</th>
                      <th>Outstanding</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(pay.data?.rows ?? []).length === 0 && !pay.loading ? (
                      <Empty cols={5}>Nothing is waiting to be paid.</Empty>
                    ) : null}
                    {(pay.data?.rows ?? []).map((r) => (
                      <tr key={s(r.id)} className={r.msmeOverdue === true ? 'row-red' : undefined}>
                        <td>{s(r.supplierName)}</td>
                        <td>{s(r.number)}</td>
                        <td>{dmy(s(r.dueDate))}</td>
                        <td>{dmy(s(r.msmeDueDate))}</td>
                        <td>{inr(s(r.outstanding))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {tab === 'age' ? (
              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      {['NOT_DUE', '0-30', '31-60', '61-90', '90+'].map((b) => (
                        <th key={b}>{b === 'NOT_DUE' ? 'Not due' : b}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(age.data?.suppliers ?? []).map((r) => (
                      <tr key={s(r.supplierId)}>
                        <td>{s(r.supplierName)}</td>
                        {['NOT_DUE', '0-30', '31-60', '61-90', '90+'].map((b) => (
                          <td key={b}>{inr(s((r.buckets as Row)[b]))}</td>
                        ))}
                      </tr>
                    ))}
                    <tr>
                      <td>
                        <b>Total</b>
                      </td>
                      {['NOT_DUE', '0-30', '31-60', '61-90', '90+'].map((b) => (
                        <td key={b}>
                          <b>{inr(s(age.data?.totals?.[b]))}</b>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}
            {tab === 'due' ? (
              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Invoices</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(due.data ?? []).map((d) => (
                      <tr key={s(d.date)} className={d.msme === true ? 'row-red' : undefined}>
                        <td>{dmy(s(d.date))}</td>
                        <td>{rowsOf(d.invoices).length}</td>
                        <td>{inr(s(d.amount))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {tab === 'prop' ? (
              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Supplier</th>
                      <th>Amount</th>
                      <th>UTR</th>
                      <th>Status</th>
                      <th />
                    <ExtraHead />
                    </tr>
                  </thead>
                  <tbody>
                    {(props.data?.rows ?? []).length === 0 && !props.loading ? (
                      <Empty cols={6}>No payments yet.</Empty>
                    ) : null}
                    {(props.data?.rows ?? []).map((p) => (
                      <tr key={p.id}>
                        <td>{s(p.number)}</td>
                        <td>{s(p.supplierName)}</td>
                        <td>{inr(s(p.amount))}</td>
                        <td>{s(p.utr)}</td>
                        <td>
                          <Pill>{p.status}</Pill>
                        </td>
                        <td>
                          {p.status === 'Approved' && actions.post ? (
                            <PostPayment
                              id={p.id}
                              onDone={() => {
                                toast('Payment posted');
                                props.reload();
                                pay.reload();
                              }}
                            />
                          ) : null}
                        </td>
                        <ExtraCells id={p.id} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        }
      />
    </>
  );
}

/** Takes a payment proposal through its steps: submit for approval, make the payment, record it from the bank. */
function ProposalsModal({ actions, onClose, onChanged }: { actions: ActionSet; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const list = useLoad(() => getJson<Row[]>('/fin/ap/proposals'), []);
  const payments = useLoad(() => listDocs('/fin/ap/payments', { status: 'Approved', size: 50 }), []);
  const made = useLoad(() => listDocs('/fin/ap/payments', { status: 'Posted', size: 50 }), []);
  const [cancelling, setCancelling] = useState<Doc | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = Array.isArray(list.data) ? list.data : [];
  const waiting = payments.data?.rows ?? [];
  const reload = (): void => {
    list.reload();
    payments.reload();
    made.reload();
    onChanged();
  };
  const run = (work: Promise<unknown>, done: string): void => {
    setMsg('');
    setBusy(true);
    work
      .then(() => {
        toast(done);
        reload();
      })
      .catch((e: unknown) => setMsg(toUiMessage(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Modal
      title="Payment proposals"
      sub="1. Submit for approval. 2. After approval, make the payment. 3. Record it with the bank account used. A recorded payment can be cancelled below."
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <ErrorBox message={msg || list.error || payments.error || made.error} />
      <div className="table-wrap proposal-list">
        <table aria-label="Payment proposals">
          <thead>
            <tr>
              <th>Proposal</th>
              <th>Supplier</th>
              <th>Bills and amounts</th>
              <th>Total</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !list.loading ? <Empty cols={6}>No payment proposal yet.</Empty> : null}
            {rows.map((p) => (
              <tr key={s(p.id)}>
                <td>
                  {s(p.number)}
                  <br />
                  <small className="muted">{dmy(s(p.createdOn))}</small>
                </td>
                <td>{s(p.supplierNames)}</td>
                <td>
                  {s(p.billList)
                    .split(';')
                    .map((b) => b.split('|'))
                    .map(([bill, amount]) => (
                      <div key={bill}>
                        {bill} · {inrExact(amount)}
                      </div>
                    ))}
                </td>
                <td>{inrExact(s(p.total))}</td>
                <td>
                  <Pill>{s(p.status) === 'Posted' ? 'Payment made' : s(p.status)}</Pill>
                </td>
                <td>
                  {(p.status === 'Draft' || p.status === 'Rejected') && actions.submit ? (
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={busy}
                      aria-label={`Submit ${s(p.number)} for approval`}
                      onClick={() => run(verb('/fin/ap/proposals', s(p.id), 'submit', {}, Number(p.version)), `${s(p.number)} sent for approval.`)}
                    >
                      Submit for approval
                    </button>
                  ) : null}
                  {p.status === 'Pending Approval' ? <small className="muted">Waiting in the Approval Inbox</small> : null}
                  {p.status === 'Approved' && actions.post ? (
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={busy}
                      aria-label={`Make payment for ${s(p.number)}`}
                      onClick={() => run(post(`/fin/ap/proposals/${s(p.id)}/to-payments`, {}), `Payment made ready for ${s(p.number)}. Record it below.`)}
                    >
                      Make payment
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Payments waiting to be recorded</h3>
      <div className="table-wrap">
        <table aria-label="Payments waiting to be recorded">
          <thead>
            <tr>
              <th>Payment</th>
              <th>Supplier</th>
              <th>Amount</th>
              <th />
            <ExtraHead />
            </tr>
          </thead>
          <tbody>
            {waiting.length === 0 && !payments.loading ? <Empty cols={4}>No payment is waiting.</Empty> : null}
            {waiting.map((p) => (
              <tr key={p.id}>
                <td>{s(p.number)}</td>
                <td>{s(p.supplierName)}</td>
                <td>{inrExact(s(p.amount))}</td>
                <td>
                  {actions.post ? (
                    <PostPayment
                      id={p.id}
                      onDone={() => {
                        toast('Payment posted');
                        reload();
                      }}
                    />
                  ) : null}
                </td>
                <ExtraCells id={p.id} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Payments recorded</h3>
      <div className="table-wrap">
        <table aria-label="Payments recorded">
          <thead>
            <tr>
              <th>Payment</th>
              <th>Supplier</th>
              <th>Amount</th>
              <th />
            <ExtraHead />
            </tr>
          </thead>
          <tbody>
            {(made.data?.rows ?? []).length === 0 && !made.loading ? <Empty cols={4}>No payment recorded yet.</Empty> : null}
            {(made.data?.rows ?? []).map((p) => (
              <tr key={p.id}>
                <td>{s(p.number)}</td>
                <td>{s(p.supplierName)}</td>
                <td>{inrExact(s(p.amount))}</td>
                <td>
                  {actions.cancel ? (
                    <button
                      type="button"
                      className="btn sm danger"
                      disabled={busy}
                      aria-label={`Cancel ${s(p.number)}`}
                      onClick={() => {
                        setMsg('');
                        setCancelling(p);
                      }}
                    >
                      Cancel payment
                    </button>
                  ) : null}
                </td>
                <ExtraCells id={p.id} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cancelling ? (
        <ReasonBox
          key={cancelling.id}
          question={`Why cancel ${s(cancelling.number)}?`}
          confirm="Confirm cancel"
          busy={busy}
          onClose={() => setCancelling(null)}
          onConfirm={(reason) => {
            const p = cancelling;
            setCancelling(null);
            run(verb('/fin/ap/payments', p.id, 'cancel', { reason }, Number(p.version)), `${s(p.number)} cancelled: its bills are open again.`);
          }}
        />
      ) : null}
    </Modal>
  );
}

function PostPayment({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [utr, setUtr] = useState('');
  const [bank, setBank] = useState('');
  const [msg, setMsg] = useState('');
  const banks = useLoad(
    () => getJson<{ id: string; name: string; kind?: string }[]>('/finance/bank-accounts'),
    [],
  );
  const kind = (banks.data ?? []).find((b) => b.id === bank)?.kind;
  const paymentMode = kind !== undefined && kind !== 'BANK' ? 'Cash' : 'NEFT';
  if (!open)
    return (
      <button type="button" className="btn sm primary" onClick={() => setOpen(true)}>
        Pay
      </button>
    );
  return (
    <Modal
      title="Record the payment"
      sub="Type the bank reference (UTR) after you pay from the bank."
      size="sm"
      onClose={() => setOpen(false)}
      footer={
        <button
          type="button"
          className="btn primary"
          disabled={!bank}
          onClick={() => {
            setMsg('');
            verb('/fin/ap/payments', id, 'post', { bankAccountId: bank, paymentMode, utr })
              .then(() => {
                setOpen(false);
                onDone();
              })
              .catch((e: unknown) => setMsg(toUiMessage(e)));
          }}
        >
          Record payment
        </button>
      }
    >
      <ErrorBox message={msg} />
      <div className="field">
        <label htmlFor="bk">Paid from *</label>
        <select id="bk" value={bank} onChange={(e) => setBank(e.target.value)}>
          <option value="">Choose…</option>
          {(banks.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="utr">UTR / reference</label>
        <input id="utr" value={utr} onChange={(e) => setUtr(e.target.value)} />
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ put-away (phone)
export function PutawayPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const list = useLoad(() => getJson<Row[]>('/wms/putaway/tasks?size=50'), []);
  const [msg, setMsg] = useState('');
  const [taking, setTaking] = useState<Row | null>(null);
  return (
    <>
      <PageHead
        title="Put Away"
        sub="Move received goods from the dock to a bin: Claim, scan the bin, Done."
      />
      <ErrorBox message={msg || list.error} />
      {(list.data ?? []).length === 0 && !list.loading ? (
        <p className="v8-sub">
          No put-away tasks. They appear after goods are received and cleared by inspection.
        </p>
      ) : null}
      {(list.data ?? []).map((t) => (
        <div key={s(t.id)} className="card">
          <b>
            {s(t.taskNo)} · {s(t.itemCode)}
          </b>{' '}
          <Pill>{s(t.status)}</Pill>
          <div>
            Qty {s(t.qty)} · Suggested bin: <b>{s(t.suggestedBinCode) || 'any'}</b> · GRN{' '}
            {s(t.grnNo)}
          </div>
          {actions.edit && t.status === 'Open' ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setMsg('');
                verb('/wms/putaway', s(t.id), 'claim')
                  .then(() => {
                    toast('Task claimed');
                    list.reload();
                  })
                  .catch((e: unknown) => setMsg(toUiMessage(e)));
              }}
            >
              Claim
            </button>
          ) : null}
          {actions.edit && t.status === 'Assigned' ? (
            <button type="button" className="btn primary" onClick={() => setTaking(t)}>
              Scan bin and finish
            </button>
          ) : null}
        </div>
      ))}
      {taking ? (
        <BinDialog
          task={taking}
          onClose={() => setTaking(null)}
          onDone={() => {
            setTaking(null);
            toast('Put-away done');
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

export function BinDialog({
  task,
  onClose,
  onDone,
}: {
  task: Row;
  onClose: () => void;
  onDone: () => void;
}) {
  const bins = useLoad(() => listBins({ warehouseId: s(task.warehouseId), page: 1 }), []);
  const [bin, setBin] = useState('');
  const [msg, setMsg] = useState('');
  const chosen = bin || s(task.suggestedBinId);
  return (
    <Modal
      title={`Put away ${s(task.taskNo)}`}
      sub="The suggested bin is pre-selected."
      size="sm"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn primary"
          disabled={!chosen}
          onClick={() => {
            setMsg('');
            verb('/wms/putaway', s(task.id), 'complete', { binId: chosen })
              .then(onDone)
              .catch((e: unknown) => setMsg(toUiMessage(e)));
          }}
        >
          Done
        </button>
      }
    >
      <ErrorBox message={msg} />
      <div className="field">
        <label htmlFor="bin">Bin *</label>
        <select id="bin" value={chosen} onChange={(e) => setBin(e.target.value)}>
          <option value="">Choose…</option>
          {(bins.data?.rows ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.code}
            </option>
          ))}
        </select>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ evaluation
export function EvaluationPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const inV40 = Boolean(useFrame());
  const [period, setPeriod] = useState(todayIso().slice(0, 7));
  const list = useLoad(() => getJson<Row[]>(`/scm/evaluation?period=${period}`), [period]);
  const [msg, setMsg] = useState('');
  return (
    <>
      <PageHead
        title="Supplier Evaluation"
        sub="Monthly score: Quality 40, Delivery 30, Cost 20, Response 10. A supplier failing compliance is graded D."
      >
        <input
          aria-label="Month"
          type="month"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        />
        {actions.add ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setMsg('');
              post('/scm/evaluation/run', { period })
                .then(() => {
                  toast('Evaluation updated');
                  list.reload();
                })
                .catch((e: unknown) => setMsg(toUiMessage(e)));
            }}
          >
            Run evaluation
          </button>
        ) : null}
      </PageHead>
      <ErrorBox message={msg || list.error} />
      {inV40 ? (
        <V40Body
          pageId="scm-evaluation"
          actions={actions}
          reloadKey={list.data}
          onChanged={list.reload}
        />
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Supplier</th>
                <th>Quality</th>
                <th>Delivery</th>
                <th>Cost</th>
                <th>Response</th>
                <th>Overall</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              {(list.data ?? []).length === 0 && !list.loading ? (
                <Empty cols={8}>No evaluation for this month yet. Click Run evaluation.</Empty>
              ) : null}
              {(list.data ?? []).map((r) => (
                <tr key={s(r.id)} className={r.riskFlag === true ? 'row-red' : undefined}>
                  <td>{s(r.rank)}</td>
                  <td>{s(r.supplierName)}</td>
                  <td>{s(r.quality)}</td>
                  <td>{s(r.delivery)}</td>
                  <td>{s(r.cost)}</td>
                  <td>{s(r.response)}</td>
                  <td>{s(r.overall)}</td>
                  <td>
                    <Pill>{s(r.grade)}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
