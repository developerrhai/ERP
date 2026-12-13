// Phase 12 inspection screens. One list + one sheet editor serve every inspection form (incoming, in-process, pre-dispatch,
// ISIR, welding, VT): the fields come from the template (R-17), the number of sample columns from the template or the
// sample quantity, the plan pre-fills the rows, each reading is judged against specification - / + tolerance, and the
// approver takes the Usage Decision.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { toUiError } from '../../lib/errors';
import { qget, qlist, qpatch, qpost } from '../../lib/qmsApi';
import type { FieldDef, Row, Template } from '../../lib/qmsApi';
import { useLoad } from '../../lib/useLoad';
import { usePagePermissions } from '../../lib/usePagePermissions';
import type { ActionSet } from '../../types';
import { dmy, Empty, ErrorBox, PageHead, Pill, todayIso } from '../finance/shared';
import { DynamicFields, fieldLabel, NA, STATUS_TONE, Tabs, s } from './Shared';
import { DateField } from '../../ui/components';
import { withPlantV40 } from '../plant/PlantV40';
import { CommentDialog, Trail, type TrailEvent } from './v2/shared';

export type Kind = 'INCOMING' | 'IN_PROCESS' | 'PRE_DISPATCH' | 'ISIR' | 'WELDING' | 'VT';
export const KIND_LABEL: Record<Kind, string> = {
  INCOMING: 'Incoming (RM)',
  IN_PROCESS: 'In-process',
  PRE_DISPATCH: 'PDI Report',
  ISIR: 'Supplier ISIR Report',
  WELDING: 'Welding',
  VT: 'Visual test (VT)',
};
/** what one sheet is called, in the dialog's heading and on the add button */
const SHEET_NAME: Record<Kind, string> = {
  INCOMING: 'Incoming RM Sheet',
  IN_PROCESS: 'In-process sheet',
  PRE_DISPATCH: 'PDI Report',
  ISIR: 'Supplier ISIR Report',
  WELDING: 'Welding sheet',
  VT: 'Visual test (VT) sheet',
};
export const addSheetLabel = (k: Kind): string => `${k === 'INCOMING' ? 'Add' : 'New'} ${SHEET_NAME[k]}`;
/** the sheet's one quantity (the lot), named as each form names it */
const QTY_LABEL: Partial<Record<Kind, string>> = {
  INCOMING: 'Received Qty',
  ISIR: 'Parts Qty',
  PRE_DISPATCH: 'Produced / Dispatch Qty',
};
/** incoming material is passed or failed; the other sheets accept or reject */
const supplierSide = (k: Kind): boolean => k === 'INCOMING' || k === 'ISIR';
export const resultWord = (k: Kind, result: string): string =>
  ({
    ACCEPTED: supplierSide(k) ? 'Pass' : 'Accepted',
    CONDITIONAL: 'Conditionally Accepted',
    DEVIATION: 'Accepted Under Deviation',
    REJECTED: supplierSide(k) ? 'Fail' : 'Rejected',
  })[result] ?? result;
/** the four sheets with the dimension grid; welding and VT keep their own column headings */
const DIMENSION_SHEETS: ReadonlySet<Kind> = new Set<Kind>(['INCOMING', 'IN_PROCESS', 'PRE_DISPATCH', 'ISIR']);
/** replaced by the Tolerance - / + columns, or removed, on sheets made with an earlier form */
const DROPPED_COLUMNS = new Set(['zone_item', 'tolerance']);
const MAX_SAMPLES = 50;

/** what the boxes of the sheet are called, for the message above it */
const BOX_NAMES: Record<string, string> = {
  docDate: 'Date', lotQty: 'Quantity', result: 'Result of the sheet', note: 'Remark / condition',
  acceptedQty: 'Accepted quantity', rejectedQty: 'Rejected quantity', label: 'Dimension / parameter', spec: 'Specification',
  method: 'Measuring method', unit: 'Unit', rowType: 'Type', checkType: 'Checkpoint', checkpoint: 'Checkpoint',
  lsl: 'Tolerance', usl: 'Tolerance', tolMinus: 'Tolerance', tolPlus: 'Tolerance', readings: 'Observations', remark: 'Remark',
};
/** The server's refusal in words: which box, and what is wrong with it. Not every box has room for its own message. */
function inWords(fields: Record<string, string>, tpl: Template | null): string {
  return Object.entries(fields)
    .map(([key, text]) => {
      const row = /^rows\.(\d+)\.([A-Za-z]+)/.exec(key);
      const field = tpl?.headerFields.find((f) => f.key === key);
      const name = row
        ? `Row ${Number(row[1]) + 1}, ${BOX_NAMES[row[2] ?? ''] ?? row[2]}`
        : field
          ? fieldLabel(field)
          : BOX_NAMES[key];
      return name ? `${name}: ${text}` : text;
    })
    .join(' · ');
}

interface RowState {
  label: string;
  spec: string;
  method: string;
  unit: string;
  rowType: 'NUMERIC' | 'ATTRIBUTE';
  lsl: string;
  usl: string;
  tolMinus: string;
  tolPlus: string;
  checkpoint: '' | 'CTQ' | 'OTHER';
  readings: string[];
  extra: Record<string, string>;
  remark: string;
  checkType: 'STANDARD' | 'CONDITIONED';
  rowStatus?: string;
}
const blankRow = (n: number, attribute: boolean): RowState => ({
  label: '',
  spec: '',
  method: '',
  unit: '',
  rowType: attribute ? 'ATTRIBUTE' : 'NUMERIC',
  lsl: '',
  usl: '',
  tolMinus: '',
  tolPlus: '',
  checkpoint: 'OTHER',
  readings: Array.from({ length: n }, () => ''),
  extra: {},
  remark: '',
  checkType: 'STANDARD',
});

// ---- limits: the same rule as toleranceLimits() of the API (qms/logic.ts), which decides the judgement
const NUMBER = /^[+-]?\d+(\.\d+)?$/;
const NOMINAL = /^\s*(?:[ØøR]\s*)?([+-]?\d+(?:\.\d+)?)\s*(?:mm|cm|µm|um|micron|°|deg|HRC|HB|kg|g|%)?\s*$/i;
const round = (n: number): number => Math.round(n * 1e6) / 1e6;
const nominalOf = (spec: string): number | null => {
  const m = NOMINAL.exec(spec)?.[1];
  return m === undefined ? null : Number(m);
};
function limitsOf(r: RowState): { lsl: number | null; usl: number | null } {
  const stored = (v: string): number | null => (v !== '' && NUMBER.test(v) ? Number(v) : null);
  const minus = r.tolMinus.replace(/\s+/g, '');
  const plus = r.tolPlus.replace(/\s+/g, '');
  if (!minus && !plus) return { lsl: stored(r.lsl), usl: stored(r.usl) };
  const base = nominalOf(r.spec);
  if (base === null || (minus && !NUMBER.test(minus)) || (plus && !NUMBER.test(plus))) return { lsl: null, usl: null };
  const down = minus.startsWith('+') ? Number(minus) : -Math.abs(Number(minus));
  return { lsl: minus ? round(base + down) : null, usl: plus ? round(base + Number(plus)) : null };
}
function outOfLimit(r: RowState, value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (r.rowType === 'ATTRIBUTE') return /^(not\s+ok|nok)$/i.test(v);
  if (!NUMBER.test(v)) return false;
  const { lsl, usl } = limitsOf(r);
  return (lsl !== null && Number(v) < lsl) || (usl !== null && Number(v) > usl);
}
/** Actual (Avg) of the numbers filled in */
function average(r: RowState): string {
  if (r.rowType === 'ATTRIBUTE') return '';
  const nums = r.readings.map((x) => x.trim()).filter((x) => NUMBER.test(x)).map(Number);
  return nums.length ? String(Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 1e4) / 1e4) : '';
}
/** A sheet saved with lower / upper limits only shows them as tolerances of its specification, when that is a number. */
function tolerancesFrom(spec: string, lsl: string, usl: string): { tolMinus: string; tolPlus: string } {
  const base = nominalOf(spec);
  const off = (limit: string): string => {
    if (base === null || limit === '') return '';
    const d = round(Number(limit) - base);
    return d > 0 ? `+${d}` : String(d);
  };
  return { tolMinus: off(lsl), tolPlus: off(usl) };
}

const fromApi = (r: Row, n: number): RowState => {
  const rd = ((r.readings as unknown[] | undefined) ?? []).map((x) => s(x));
  while (rd.length < n) rd.push('');
  const tol =
    s(r.tolMinus) || s(r.tolPlus)
      ? { tolMinus: s(r.tolMinus), tolPlus: s(r.tolPlus) }
      : tolerancesFrom(s(r.spec), s(r.lsl), s(r.usl));
  return {
    label: s(r.label),
    spec: s(r.spec),
    method: s(r.method),
    unit: s(r.unit),
    rowType: s(r.rowType) === 'ATTRIBUTE' ? 'ATTRIBUTE' : 'NUMERIC',
    lsl: s(r.lsl),
    usl: s(r.usl),
    ...tol,
    checkpoint: s(r.checkpoint) === 'CTQ' ? 'CTQ' : s(r.checkpoint) === 'OTHER' ? 'OTHER' : '',
    readings: rd,
    extra: (r.extra as Record<string, string> | undefined) ?? {},
    remark: s(r.remark),
    checkType: s(r.checkType) === 'CONDITIONED' ? 'CONDITIONED' : 'STANDARD',
    rowStatus: s(r.rowStatus),
  };
};
const toApi = (r: RowState, samples: number) => {
  const toleranced = r.rowType === 'NUMERIC' && (r.tolMinus.trim() !== '' || r.tolPlus.trim() !== '');
  return {
    label: r.label,
    spec: r.spec || null,
    method: r.method || null,
    unit: r.unit || null,
    rowType: r.rowType,
    lsl: r.rowType === 'NUMERIC' && !toleranced && r.lsl !== '' ? r.lsl : null,
    usl: r.rowType === 'NUMERIC' && !toleranced && r.usl !== '' ? r.usl : null,
    tolMinus: toleranced ? r.tolMinus || null : null,
    tolPlus: toleranced ? r.tolPlus || null : null,
    checkpoint: r.checkpoint || null,
    readings: Array.from({ length: samples }, (_, i) => r.readings[i] ?? ''),
    extra: r.extra,
    remark: r.remark || null,
    checkType: r.checkType,
  };
};
const STATUS_WORDS: Record<string, string> = {
  PENDING: 'Waiting',
  OK: 'OK',
  NOT_OK: 'NOT OK',
  NA: 'No limit',
};
const RED = { color: '#c62828', borderColor: '#c62828', fontWeight: 700 } as const;

/** A rejected or failed sheet raises a Conformance NCR from here, for people who may add one. */
function RaiseNcr({ kind, doc, rows }: { kind: Kind; doc: Row; rows: RowState[] }) {
  const toast = useToast();
  const { actions } = usePagePermissions('qms-conformance-ncr');
  const failed = rows.filter((r) => r.rowStatus === 'NOT_OK');
  const [open, setOpen] = useState(false);
  const [defect, setDefect] = useState('');
  const [containment, setContainment] = useState('');
  const [qty, setQty] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [raised, setRaised] = useState('');
  if (!actions.add) return null;
  const start = (): void => {
    setDefect(
      failed.length
        ? `${failed.map((r) => r.label).join(', ')} out of specification`.slice(0, 200)
        : s(doc.decisionNote) || s(doc.resultNote),
    );
    setQty(Number(doc.rejectedQty) > 0 ? String(Number(doc.rejectedQty)) : '');
    setMsg('');
    setOpen(true);
  };
  const create = async (): Promise<void> => {
    setBusy(true);
    setMsg('');
    const found = failed.map((r) => `${r.label}: specification ${r.spec || '-'}, observed ${r.readings.filter(Boolean).join(', ')}`);
    const head = (doc.header as Record<string, unknown> | undefined) ?? {};
    const ref = (key: string): string | null => s(head[key]).trim().slice(0, 60) || null;
    const drawing = ref('drawing_no');
    try {
      const out = await qpost('/ncrs', {
        type: 'CONFORMANCE',
        result: 'NON_CONFORMANCE',
        itemId: s(doc.itemId) || null,
        reference: s(doc.number),
        process: SHEET_NAME[kind],
        title: defect.trim(),
        description: [`Defect: ${defect.trim()}`, `Containment action: ${containment.trim() || '-'}`, ...found, `Raised from ${s(doc.number)}.`]
          .join('\n')
          .slice(0, 2000),
        qty: qty.trim() || null,
        poNo: ref('po_no'),
        invoiceNo: ref('invoice_no'),
        drawingNo: drawing === NA ? null : drawing,
        drawingNa: drawing === NA,
      });
      setRaised(s(out.number));
      setOpen(false);
      toast(`Raised ${s(out.number)}`);
    } catch (e) {
      const u = toUiError(e);
      setMsg(Object.values(u.fields)[0] ?? u.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p>
        {raised ? (
          <>
            NCR <b>{raised}</b> raised. <Link to="/m/qms-conformance-ncr">Open the NCR register</Link>
          </>
        ) : (
          <button type="button" className="btn danger" onClick={start}>
            Raise NCR
          </button>
        )}
      </p>
      {open ? (
        <Modal
          title={`Raise NCR for ${s(doc.number)}`}
          size="sm"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Close
              </button>
              <button type="button" className="btn primary" disabled={busy || defect.trim().length < 3} onClick={() => void create()}>
                Create NCR
              </button>
            </>
          }
        >
          <ErrorBox message={msg} />
          <p>The part and the sheet number are taken from this sheet.</p>
          <div className="field">
            <label htmlFor="ncr-defect">Defect *</label>
            <input id="ncr-defect" maxLength={200} value={defect} onChange={(e) => setDefect(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ncr-contain">Containment action</label>
            <textarea id="ncr-contain" rows={3} maxLength={1000} value={containment} onChange={(e) => setContainment(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ncr-rej">Quantity affected</label>
            <input id="ncr-rej" value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
        </Modal>
      ) : null}
    </>
  );
}

export function SheetEditor({
  kind,
  id,
  actions,
  onClose,
  onChanged,
}: {
  kind: Kind;
  id: string | null;
  actions: ActionSet;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [doc, setDoc] = useState<Row | null>(null);
  const [tpl, setTpl] = useState<Template | null>(null);
  const [header, setHeader] = useState<Record<string, unknown>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<RowState[]>([]);
  const [docDate, setDocDate] = useState(todayIso());
  const [lotQty, setLotQty] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [result, setResult] = useState('');
  const [note, setNote] = useState('');
  const [acc, setAcc] = useState('');
  const [rej, setRej] = useState('');
  const [dnote, setDnote] = useState('');
  const [reason, setReason] = useState('');
  const [returning, setReturning] = useState(false);
  const [busy, setBusy] = useState(false);

  const status = doc ? s(doc.status) : 'Draft';
  const editable = doc ? status === 'Draft' && actions.edit : actions.add;
  const configured = tpl?.rowConfig.readings ?? 1;
  const sample = Math.floor(Number(s(header.sample_qty)));
  const readings = Math.max(
    configured,
    Number.isFinite(sample) ? Math.min(sample, MAX_SAMPLES) : 0,
    // a sample quantity that was lowered never hides what is already filled in
    ...rows.map((r) => r.readings.reduce((n, v, i) => (v.trim() ? i + 1 : n), 0)),
  );
  const attribute = tpl?.rowConfig.attribute === true;
  const customerKey = tpl?.headerFields.find((f) => f.type === 'customer')?.key;
  const itemKey = tpl?.headerFields.find((f) => f.type === 'item')?.key;
  const [custRef, setCustRef] = useState('');
  const customerId = custRef;
  const itemId = itemKey ? s(header[itemKey]) : '';
  const supplierKey = tpl?.headerFields.find((f) => f.type === 'supplier')?.key;
  const supplierId = supplierKey ? s(header[supplierKey]) : '';
  const has = (key: string): boolean => tpl?.headerFields.some((f) => f.key === key) === true;
  /** what was filled in for the person, so that picking another part may replace it but never what they typed */
  const filled = useRef<Record<string, string>>({});

  // load an existing sheet
  useEffect(() => {
    if (!id) return;
    let alive = true;
    qget(`/inspections/${id}`)
      .then((d) => {
        if (!alive) return;
        const snap = d.templateSnapshot as {
          headerFields: FieldDef[];
          rowConfig: Template['rowConfig'];
          name: string;
          version: number;
        };
        setDoc(d);
        setTpl({
          id: s(d.templateId),
          kind,
          name: snap.name,
          version: snap.version,
          customerId: null,
          headerFields: snap.headerFields,
          rowConfig: snap.rowConfig,
          closeRequires: [],
          status: 'ACTIVE',
        });
        const saved = { ...((d.header as Record<string, unknown>) ?? {}) };
        // a goods-receipt lot brings its PO and invoice / challan with it
        const grn = d.grn as Row | null | undefined;
        if (grn && s(d.status) === 'Draft') {
          const linked: [string, string][] = [
            ['po_no', s(grn.poNo)],
            ['invoice_no', s(grn.invoiceNo)],
          ];
          for (const [key, v] of linked)
            if (v && !s(saved[key]) && snap.headerFields.some((f) => f.key === key)) saved[key] = v;
        }
        setHeader(saved);
        setLabels((d.headerLabels as Record<string, string>) ?? {});
        const n = snap.rowConfig.readings ?? 1;
        setRows(((d.rows as Row[]) ?? []).map((r) => fromApi(r, n)));
        setDocDate(s(d.docDate));
        setLotQty(s(d.lotQty));
        setResult(s(d.result));
        setAcc(s(d.lotQty));
        setRej('0');
      })
      .catch((e: unknown) => alive && setMsg(toUiError(e).message));
    return () => {
      alive = false;
    };
  }, [id, kind]);

  // new sheet: the template follows the customer chosen (customer-wise formats)
  useEffect(() => {
    if (id) return;
    let alive = true;
    qget<Template>('/templates/resolve', { kind, customerId: customerId || undefined })
      .then((t) => {
        if (!alive) return;
        setTpl(t);
        setHeader((h) =>
          Object.fromEntries(
            Object.entries(h).filter(([k]) => t.headerFields.some((f) => f.key === k)),
          ),
        );
      })
      .catch((e: unknown) => alive && setMsg(toUiError(e).message));
    return () => {
      alive = false;
    };
  }, [id, kind, customerId]);

  // new sheet: PO No. (and, for a waiting lot, invoice / challan and quantity) come with the part
  useEffect(() => {
    if (id || doc || !itemId || !tpl) return;
    if (!tpl.headerFields.some((f) => f.key === 'po_no')) return;
    let alive = true;
    qget('/po-ref', { kind, itemId, supplierId: supplierId || undefined, customerId: customerId || undefined })
      .then((p) => {
        if (!alive) return;
        setHeader((h) => {
          const next = { ...h };
          const values: [string, string][] = [['po_no', s(p.poNo)]];
          if (supplierSide(kind)) values.push(['invoice_no', s(p.invoiceNo)]);
          for (const [key, v] of values) {
            if (!tpl.headerFields.some((f) => f.key === key)) continue;
            const now = s(next[key]);
            if (now === '' || now === filled.current[key]) {
              next[key] = v;
              filled.current[key] = v;
            }
          }
          return next;
        });
        const qtyNow = s(p.receivedQty) ? String(Number(p.receivedQty)) : '';
        if (qtyNow) setLotQty((cur) => cur || qtyNow);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, doc, kind, itemId, supplierId, customerId, tpl]);

  // new sheet: a plan for the chosen item pre-fills the rows
  useEffect(() => {
    if (id || !itemId || !tpl) return;
    let alive = true;
    qget('/plans/preview', { kind, itemId, customerId: customerId || undefined })
      .then((p) => {
        if (!alive) return;
        const planRows = (p.rows as Row[]) ?? [];
        if (planRows.length === 0) return;
        setRows((cur) =>
          cur.some((r) => r.label.trim() !== '')
            ? cur
            : planRows.map((r) => fromApi({ ...r, readings: [] }, tpl.rowConfig.readings ?? 1)),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, kind, itemId, customerId, tpl]);

  /** `sent`: the screen position of each row that was sent, as the server counts only those */
  const bad = (e: unknown, sent?: number[]) => {
    const u = toUiError(e);
    const fields = Object.fromEntries(
      Object.entries(u.fields ?? {}).map(([key, text]) => [
        sent ? key.replace(/^rows\.(\d+)/, (_, n: string) => `rows.${sent[Number(n)] ?? n}`) : key,
        text,
      ]),
    );
    setMsg(u.code === 'VALIDATION_ERROR' && Object.keys(fields).length > 0 ? inWords(fields, tpl) : u.message);
    setErrors(fields);
  };
  const setRow = (i: number, patch: Partial<RowState>) =>
    setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  async function save(): Promise<Row | null> {
    setMsg('');
    setErrors({});
    const named = rows.map((r, i) => ({ r, i })).filter((x) => x.r.label.trim() !== '');
    try {
      const body = {
        docDate,
        header,
        rows: named.map((x) => toApi(x.r, readings)),
        // the lot of a goods receipt is fixed: the server refuses any lot quantity sent for it
        ...(lotQty && s(doc?.sourceType) !== 'GRN_LINE' ? { lotQty } : {}),
      };
      const d = doc
        ? await qpatch(`/inspections/${s(doc.id)}`, Number(doc.version), body)
        : await qpost('/inspections', { kind, ...body, templateId: tpl?.id });
      setDoc(d);
      setLabels((d.headerLabels as Record<string, string>) ?? labels);
      setHeader((d.header as Record<string, unknown>) ?? header);
      setRows(((d.rows as Row[]) ?? []).map((r) => fromApi(r, configured)));
      toast(`Saved ${s(d.number)}`);
      onChanged();
      return d;
    } catch (e) {
      bad(e, named.map((x) => x.i));
      return null;
    }
  }
  async function submit() {
    setBusy(true);
    try {
      const d = await save();
      if (!d) return;
      const out = await qpost(
        `/inspections/${s(d.id)}/submit`,
        { ...(result ? { result } : {}), ...(note ? { note } : {}) },
        Number(d.version),
      );
      setDoc(out);
      setHeader((out.header as Record<string, unknown>) ?? header);
      setRows(((out.rows as Row[]) ?? []).map((r) => fromApi(r, configured)));
      setAcc(s(out.lotQty));
      setRej('0');
      toast(`Submitted ${s(out.number)}`);
      onChanged();
    } catch (e) {
      bad(e);
    } finally {
      setBusy(false);
    }
  }
  async function decide() {
    if (!doc) return;
    setBusy(true);
    setMsg('');
    setErrors({});
    try {
      const out = await qpost(`/inspections/${s(doc.id)}/decide`, {
        acceptedQty: acc || '0',
        rejectedQty: rej || '0',
        ...(dnote ? { note: dnote } : {}),
      });
      setDoc(out);
      setHeader((h) => (out.header as Record<string, unknown>) ?? h);
      toast(`Usage decision recorded for ${s(out.number)}`);
      onChanged();
    } catch (e) {
      bad(e);
    } finally {
      setBusy(false);
    }
  }
  async function hold() {
    if (!doc) return;
    setBusy(true);
    setMsg('');
    setErrors({});
    try {
      const out = await qpost(`/inspections/${s(doc.id)}/hold`, { note: dnote });
      setDoc(out);
      toast(`${s(out.number)} is on hold. The seniors have been told.`);
      onChanged();
    } catch (e) {
      bad(e);
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    if (!doc) return;
    setBusy(true);
    try {
      const out = await qpost(`/inspections/${s(doc.id)}/cancel`, { reason });
      setDoc(out);
      toast(`Cancelled ${s(out.number)}`);
      onChanged();
    } catch (e) {
      bad(e);
    } finally {
      setBusy(false);
    }
  }

  const dimension = DIMENSION_SHEETS.has(kind);
  const extraCols = (tpl?.rowConfig.extra ?? []).filter((c) => !DROPPED_COLUMNS.has(c.key));
  const title = doc ? `${SHEET_NAME[kind]} · ${s(doc.number)}` : addSheetLabel(kind);
  const qtyLabel = QTY_LABEL[kind] ?? 'Lot quantity';
  const onHold = status === 'Submitted' && s(doc?.decision) === 'HOLD';
  const rejected = doc !== null && status !== 'Cancelled' && (s(doc.result) === 'REJECTED' || Number(doc.rejectedQty) > 0);
  const readingError = errors[Object.keys(errors).find((k) => k.endsWith('.readings')) ?? ''];
  return (
    <Modal
      title={title}
      sub={tpl ? `${tpl.name} · version ${tpl.version}` : 'Loading the form…'}
      onClose={onClose}
      footer={
        <>
          {editable ? (
            <button
              type="button"
              className="btn"
              disabled={busy || !tpl}
              onClick={() => void save()}
            >
              Save draft
            </button>
          ) : null}
          {doc && status === 'Draft' && actions.submit ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void submit()}
            >
              Submit sheet
            </button>
          ) : null}
        </>
      }
    >
      <ErrorBox message={msg} />
      {doc && s(doc.sourceType) === 'GRN_LINE' ? (
        <div className="msg info show static">
          Goods receipt {s((doc.grn as Row | null)?.grnNo)} · lot of {s(doc.lotQty)}{' '}
          {s((doc.grn as Row | null)?.uom)}. The stock stays in <b>Quality Inspection</b> until the
          usage decision.
        </div>
      ) : null}
      {doc && doc.returnComment ? (
        <div className="msg warn show static" role="status">
          Returned by {s(doc.returnedByName) || 'the approver'}: {s(doc.returnComment)}
        </div>
      ) : null}
      {doc ? (
        <p>
          <Pill tone={STATUS_TONE[status]}>{status}</Pill>{' '}
          {doc.result ? <Pill tone={STATUS_TONE[s(doc.result)]}>{resultWord(kind, s(doc.result))}</Pill> : null}{' '}
          {onHold ? <Pill tone={STATUS_TONE.HOLD}>Hold</Pill> : null}
        </p>
      ) : null}
      {onHold ? (
        <div className="msg warn show static" role="status">
          On hold: {s(doc?.decisionNote)}. No stock has moved; take the usage decision after the review.
        </div>
      ) : null}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="sh-date">Date *</label>
          <DateField
            id="sh-date"
            value={docDate}
            disabled={!editable}
            onChange={(e) => setDocDate(e.target.value)}
          />
        </div>
        {!doc || editable || doc.lotQty !== null ? (
          <div className="field">
            <label htmlFor="sh-lot">{qtyLabel}</label>
            <input
              id="sh-lot"
              value={lotQty}
              disabled={!editable || s(doc?.sourceType) === 'GRN_LINE'}
              onChange={(e) => setLotQty(e.target.value)}
            />
            {errors.lotQty ? <div className="field-error">{errors.lotQty}</div> : null}
          </div>
        ) : null}
        {has('sample_qty') ? (
          <div className="field">
            <label htmlFor="sh-sample">Sample Qty</label>
            <input
              id="sh-sample"
              type="number"
              min={0}
              value={s(header.sample_qty)}
              disabled={!editable}
              onChange={(e) => setHeader((h) => ({ ...h, sample_qty: e.target.value }))}
            />
            {errors.sample_qty ? <div className="field-error">{errors.sample_qty}</div> : null}
          </div>
        ) : null}
      </div>
      {tpl ? (
        <DynamicFields
          idPrefix="sh"
          fields={tpl.headerFields.filter((f) => f.key !== 'sample_qty')}
          values={header}
          labels={labels}
          errors={errors}
          readOnly={!editable}
          onChange={(k, v, l) => {
            setHeader((h) => ({ ...h, [k]: v }));
            if (k === customerKey && typeof v === 'string') setCustRef(v);
            if (l !== undefined) setLabels((x) => ({ ...x, [k]: l }));
          }}
        />
      ) : null}

      <h3>Readings</h3>
      {errors.rows ? <div className="field-error">{errors.rows}</div> : null}
      <div className="card table-wrap" style={{ overflowX: 'auto' }}>
        <table className="qm-readings">
          <thead>
            <tr>
              <th>{dimension ? 'Dimension / Parameter' : (tpl?.rowConfig.labelHeader ?? 'Dimension / Parameter')}</th>
              {extraCols.map((c) => (
                <th key={c.key}>{c.label}</th>
              ))}
              <th>Specification</th>
              <th>Tolerance (-)</th>
              <th>Tolerance (+)</th>
              <th>Measuring Method</th>
              <th>Type</th>
              <th>Checkpoint</th>
              {Array.from({ length: readings }, (_, i) => (
                <th key={i}>
                  {dimension ? 'Sample' : (tpl?.rowConfig.readingLabel ?? 'Sample')} {readings > 1 ? i + 1 : ''}
                </th>
              ))}
              <th>Actual (Avg)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <Empty cols={9 + readings + extraCols.length}>
                No rows yet. Add a characteristic below, or pick an item that has an inspection
                plan.
              </Empty>
            ) : null}
            {rows.map((r, i) => {
              const limits = limitsOf(r);
              const toleranced = r.tolMinus !== '' || r.tolPlus !== '';
              const avg = average(r);
              const cellError = errors[`rows.${i}.tolMinus`] ?? errors[`rows.${i}.lsl`] ?? errors[`rows.${i}.usl`];
              return (
                <tr key={i} className={r.rowStatus === 'NOT_OK' ? 'row-red' : undefined}>
                  <td>
                    <input
                      aria-label={`Characteristic ${i + 1}`}
                      style={{ minWidth: 150 }}
                      value={r.label}
                      disabled={!editable}
                      onChange={(e) => setRow(i, { label: e.target.value })}
                    />
                    {errors[`rows.${i}.label`] ? (
                      <div className="field-error">{errors[`rows.${i}.label`]}</div>
                    ) : null}
                  </td>
                  {extraCols.map((c) => (
                    <td key={c.key}>
                      <input
                        aria-label={`${c.label} ${i + 1}`}
                        value={r.extra[c.key] ?? ''}
                        disabled={!editable}
                        onChange={(e) =>
                          setRow(i, { extra: { ...r.extra, [c.key]: e.target.value } })
                        }
                      />
                    </td>
                  ))}
                  <td>
                    <input
                      aria-label={`Specification ${i + 1}`}
                      style={{ minWidth: 100 }}
                      value={r.spec}
                      disabled={!editable}
                      onChange={(e) => setRow(i, { spec: e.target.value })}
                    />
                  </td>
                  {(['tolMinus', 'tolPlus'] as const).map((side) => (
                    <td key={side}>
                      <input
                        aria-label={`Tolerance ${side === 'tolMinus' ? '-' : '+'} ${i + 1}`}
                        style={{ minWidth: 72 }}
                        placeholder={side === 'tolMinus' ? '-0.05' : '+0.05'}
                        value={r[side]}
                        disabled={!editable || r.rowType === 'ATTRIBUTE'}
                        // a typed tolerance replaces limits saved earlier
                        onChange={(e) =>
                          setRow(i, { ...(side === 'tolMinus' ? { tolMinus: e.target.value } : { tolPlus: e.target.value }), lsl: '', usl: '' })
                        }
                      />
                      {side === 'tolPlus' && !toleranced && (limits.lsl !== null || limits.usl !== null) ? (
                        <small className="qv-sub">
                          Limits {limits.lsl ?? '—'} to {limits.usl ?? '—'}
                        </small>
                      ) : null}
                      {side === 'tolPlus' && !toleranced && r.extra.tolerance ? (
                        <small className="qv-sub">{r.extra.tolerance}</small>
                      ) : null}
                      {side === 'tolMinus' && cellError ? <div className="field-error">{cellError}</div> : null}
                    </td>
                  ))}
                  <td>
                    <input
                      aria-label={`Measuring method ${i + 1}`}
                      style={{ minWidth: 110 }}
                      value={r.method}
                      disabled={!editable}
                      onChange={(e) => setRow(i, { method: e.target.value })}
                    />
                  </td>
                  <td>
                    <select
                      aria-label={`Type ${i + 1}`}
                      value={r.rowType}
                      disabled={!editable}
                      onChange={(e) => setRow(i, { rowType: e.target.value as RowState['rowType'] })}
                    >
                      <option value="NUMERIC">Dimensional</option>
                      <option value="ATTRIBUTE">Visual</option>
                    </select>
                  </td>
                  <td>
                    <select
                      aria-label={`Checkpoint ${i + 1}`}
                      value={r.checkpoint}
                      disabled={!editable}
                      onChange={(e) => setRow(i, { checkpoint: e.target.value as RowState['checkpoint'] })}
                    >
                      <option value="">—</option>
                      <option value="CTQ">CTQ</option>
                      <option value="OTHER">Other</option>
                    </select>
                    {editable || r.checkType === 'CONDITIONED' ? (
                      <label
                        className="x-d-flex"
                        title="Conditioned: if this checkpoint is out of limit the sheet is conditionally accepted instead of rejected"
                      >
                        <input
                          type="checkbox"
                          aria-label={`Conditioned ${i + 1}`}
                          checked={r.checkType === 'CONDITIONED'}
                          disabled={!editable}
                          onChange={(e) => setRow(i, { checkType: e.target.checked ? 'CONDITIONED' : 'STANDARD' })}
                        />{' '}
                        Conditioned
                      </label>
                    ) : null}
                    {errors[`rows.${i}.checkType`] ? <div className="field-error">{errors[`rows.${i}.checkType`]}</div> : null}
                  </td>
                  {Array.from({ length: readings }, (_, k) => {
                    const v = r.readings[k] ?? '';
                    const out = outOfLimit(r, v);
                    return (
                      <td key={k}>
                        <input
                          aria-label={`Reading ${k + 1} of row ${i + 1}`}
                          aria-invalid={out ? true : undefined}
                          style={{ minWidth: 80, ...(out ? RED : {}) }}
                          value={v}
                          disabled={!editable}
                          placeholder={r.rowType === 'ATTRIBUTE' ? 'OK / NOT OK' : ''}
                          onChange={(e) =>
                            setRow(i, {
                              readings: Array.from({ length: Math.max(readings, r.readings.length) }, (_x, j) =>
                                j === k ? e.target.value : (r.readings[j] ?? ''),
                              ),
                            })
                          }
                        />
                      </td>
                    );
                  })}
                  <td style={avg && outOfLimit(r, avg) ? RED : undefined}>{avg || '—'}</td>
                  <td>
                    {r.rowStatus ? (
                      <Pill
                        tone={
                          r.rowStatus === 'NOT_OK'
                            ? 'rejected'
                            : r.rowStatus === 'OK'
                              ? 'approved'
                              : 'draft'
                        }
                      >
                        {r.rowStatus === 'NOT_OK' && r.checkType === 'CONDITIONED' ? 'Conditioned' : (STATUS_WORDS[r.rowStatus] ?? r.rowStatus)}
                      </Pill>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {readingError ? <div className="field-error">{readingError}</div> : null}
      {editable ? (
        <button
          type="button"
          className="btn"
          onClick={() => setRows((c) => [...c, blankRow(readings, attribute)])}
        >
          + Add characteristic
        </button>
      ) : null}

      {doc && status === 'Draft' && actions.submit ? (
        <>
          <h3>Result</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="sh-result">Result of the sheet</label>
              <select id="sh-result" value={result} onChange={(e) => setResult(e.target.value)}>
                <option value="">Automatic from the readings</option>
                <option value="ACCEPTED">{resultWord(kind, 'ACCEPTED')}</option>
                <option value="CONDITIONAL">{resultWord(kind, 'CONDITIONAL')}</option>
                {supplierSide(kind) ? <option value="DEVIATION">{resultWord(kind, 'DEVIATION')}</option> : null}
                <option value="REJECTED">{resultWord(kind, 'REJECTED')}</option>
              </select>
              {errors.result ? <div className="field-error">{errors.result}</div> : null}
            </div>
            <div className="field">
              <label htmlFor="sh-note">Remark / condition</label>
              <input id="sh-note" value={note} onChange={(e) => setNote(e.target.value)} />
              {errors.note ? <div className="field-error">{errors.note}</div> : null}
            </div>
          </div>
        </>
      ) : null}

      {doc && status === 'Submitted' && actions.approve ? (
        <>
          <h3>Usage decision</h3>
          <p>
            Accepted quantity becomes <b>Unrestricted</b> stock. Rejected quantity becomes{' '}
            <b>Blocked</b> and goes to the rejection register.
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ud-acc">Accepted quantity *</label>
              <input id="ud-acc" value={acc} onChange={(e) => setAcc(e.target.value)} />
              {errors.acceptedQty ? <div className="field-error">{errors.acceptedQty}</div> : null}
            </div>
            <div className="field">
              <label htmlFor="ud-rej">Rejected quantity *</label>
              <input id="ud-rej" value={rej} onChange={(e) => setRej(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ud-note">Reason (defect or condition)</label>
              <input id="ud-note" value={dnote} onChange={(e) => setDnote(e.target.value)} />
              {errors.note ? <div className="field-error">{errors.note}</div> : null}
            </div>
          </div>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => void decide()}
          >
            Record usage decision
          </button>{' '}
          {supplierSide(kind) ? (
            <>
              <button
                type="button"
                className="btn"
                disabled={busy || dnote.trim().length < 3}
                title={dnote.trim().length < 3 ? 'Type the reason for the hold first.' : 'No stock moves; the QA Head and Plant Head are told.'}
                onClick={() => void hold()}
              >
                Hold
              </button>{' '}
            </>
          ) : null}
          <button type="button" className="btn" disabled={busy} onClick={() => setReturning(true)}>
            Return
          </button>
        </>
      ) : null}
      {returning && doc ? (
        <CommentDialog
          title="Return"
          text={`${s(doc.number)} goes back to the inspector as a draft.`}
          label="Add Comment"
          action="Return"
          onClose={() => setReturning(false)}
          onSubmit={async (comment) => {
            const out = await qpost(`/inspections/${s(doc.id)}/return`, { comment });
            setDoc(out);
            setResult('');
            setReturning(false);
            toast(`${s(out.number)} returned.`);
            onChanged();
          }}
        />
      ) : null}
      {doc && ((doc.events as TrailEvent[] | undefined)?.length ?? 0) > 0 ? (
        <>
          <h3>Approval trail</h3>
          <Trail events={doc.events as TrailEvent[]} />
        </>
      ) : null}
      {doc && status === 'Decided' ? (
        <p>
          Decision: <b>{s(doc.decision)}</b> · accepted {s(doc.acceptedQty)} · rejected{' '}
          {s(doc.rejectedQty)}
          {doc.decisionNote ? ` · ${s(doc.decisionNote)}` : ''}
        </p>
      ) : null}
      {doc && rejected && ['INCOMING', 'IN_PROCESS', 'PRE_DISPATCH'].includes(kind) ? (
        <RaiseNcr kind={kind} doc={doc} rows={rows} />
      ) : null}
      {doc &&
      ['Draft', 'Submitted'].includes(status) &&
      s(doc.sourceType) !== 'GRN_LINE' &&
      actions.cancel ? (
        <div className="toolbar">
          <input
            aria-label="Reason for cancelling"
            placeholder="Reason for cancelling"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            type="button"
            className="btn"
            disabled={busy || reason.trim().length < 3}
            title={reason.trim().length < 3 ? 'Type the reason for cancelling first.' : undefined}
            onClick={() => void cancel()}
          >
            Cancel this sheet
          </button>
        </div>
      ) : null}
    </Modal>
  );
}

export function InspectionPageBody({
  kinds,
  title,
  sub,
  actions,
}: {
  kinds: Kind[];
  title: string;
  sub: string;
  actions: ActionSet;
}) {
  const [tab, setTab] = useState<Kind | 'ALL'>(
    kinds.length === 1 ? (kinds[0] as Kind) : kinds.length ? (kinds[0] as Kind) : 'ALL',
  );
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<{ kind: Kind; id: string | null } | null>(null);
  const list = useLoad(
    () => qlist('/inspections', { ...(tab !== 'ALL' ? { kind: tab } : {}), status, q }),
    [tab, status, q],
  );
  const tabs = useMemo<[Kind | 'ALL', string][]>(
    () =>
      kinds.length === 0 ? [['ALL', 'All inspections']] : kinds.map((k) => [k, KIND_LABEL[k]]),
    [kinds],
  );
  const newKind = tab === 'ALL' ? null : tab;
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <PageHead title={title} sub={sub}>
        {actions.add ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => (newKind ? setEditing({ kind: newKind, id: null }) : setChoosing(true))}
          >
            + {newKind ? addSheetLabel(newKind) : 'New inspection sheet'}
          </button>
        ) : null}
      </PageHead>
      {tabs.length > 1 ? <Tabs tabs={tabs} value={tab} onChange={setTab} /> : null}
      <div className="toolbar">
        <label htmlFor="in-q">Search</label>
        <input
          id="in-q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Number, item, party"
        />
        <label htmlFor="in-st">Status</label>
        <select id="in-st" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          {['Draft', 'Submitted', 'Decided', 'Cancelled'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <ErrorBox message={list.error} />
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Number</th>
              {tab === 'ALL' ? <th>Type</th> : null}
              <th>Date</th>
              <th>Item</th>
              <th>Supplier / customer</th>
              <th>Qty</th>
              <th>Result</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.data && list.data.rows.length === 0 && !list.loading ? (
              <Empty cols={8}>
                No inspection sheets yet.{' '}
                {actions.add
                  ? 'Use the add button above, or post a goods receipt of an item that needs inspection.'
                  : ''}
              </Empty>
            ) : null}
            {(list.data?.rows ?? []).map((r) => (
              <tr key={s(r.id)}>
                <td>
                  <button
                    type="button"
                    className="link"
                    onClick={() => setEditing({ kind: s(r.kind) as Kind, id: s(r.id) })}
                  >
                    {s(r.number)}
                  </button>
                </td>
                {tab === 'ALL' ? <td>{KIND_LABEL[s(r.kind) as Kind]}</td> : null}
                <td>{dmy(s(r.docDate))}</td>
                <td>{s(r.itemName)}</td>
                <td>{s(r.supplierName) || s(r.customerName)}</td>
                <td>{s(r.lotQty)}</td>
                <td>
                  {r.result ? <Pill tone={STATUS_TONE[s(r.result)]}>{resultWord(s(r.kind) as Kind, s(r.result))}</Pill> : null}
                </td>
                <td>
                  <Pill tone={STATUS_TONE[s(r.status)]}>{s(r.status)}</Pill>{' '}
                  {s(r.status) === 'Submitted' && s(r.decision) === 'HOLD' ? <Pill tone={STATUS_TONE.HOLD}>Hold</Pill> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {choosing ? (
        <Modal
          title="New inspection sheet"
          sub="Which inspection is it?"
          size="sm"
          onClose={() => setChoosing(false)}
          footer={
            <button type="button" className="btn" onClick={() => setChoosing(false)}>
              Close
            </button>
          }
        >
          <div className="actions">
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <button
                key={k}
                type="button"
                className="btn"
                onClick={() => {
                  setChoosing(false);
                  setEditing({ kind: k, id: null });
                }}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
      {editing ? (
        <SheetEditor
          kind={editing.kind}
          id={editing.id}
          actions={actions}
          onClose={() => setEditing(null)}
          onChanged={list.reload}
        />
      ) : null}
    </>
  );
}

export const InspectionPage = withPlantV40((p: { kinds: string[] }) => p.kinds.length === 0 ? 'qms-inspections' : p.kinds.includes('INCOMING') ? 'qms-incoming' : p.kinds.includes('IN_PROCESS') ? 'qms-process' : p.kinds.includes('PRE_DISPATCH') ? 'qms-final' : p.kinds.includes('ISIR') ? 'qms-supplier' : null, InspectionPageBody);
