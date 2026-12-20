// One screen for the header + lines purchasing documents: Purchase Requisition, RFQ, Vendor Quotation, Purchase Order,
// Rate Contract and Debit Note. A document goes Draft -> Submit -> Approved (-> Post / Cancel where it posts).
// The list, the "New" form (header fields + line grid) and the detail dialog are driven by a small config per page.
import { useExtraColumns, useExtraFields } from '../../components/ExtraFields';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { EmailDocDialog } from '../../components/EmailDocDialog';
import { HistoryDrawer, MoveForwardDialog } from '../../components/MoveForward';
import { docsMailApi, saveFile } from '../../lib/docsMailApi';
import { Combobox } from '../../ui/components';
import { amountInWords } from '../../ui/words';
import { formatINR } from '../../ui/format';
import { Modal } from '../../components/Modal';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/Toast';
import { WorkflowStrip } from '../../components/WorkflowStrip';
import { toUiError, toUiMessage } from '../../lib/errors';
import { lookupItems, lookupWarehouses, type Ref } from '../../lib/inventoryApi';
import {
  createDoc,
  deleteDoc,
  getDoc,
  getJson,
  listDocs,
  lookupCustomers,
  lookupLeads,
  lookupSalespeople,
  salesOnly,
  type Person,
  lookupSuppliers,
  updateDoc,
  verb,
  type Doc,
  type Option,
  type Row,
} from '../../lib/scmApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { dmy, Empty, ErrorBox, inr, PageHead, Pill, todayIso } from '../finance/shared';
import { useFrame } from '../frame/V40TabFrame';
import { InvoicePreview } from '../sales/InvoicePreview';
import { PoBalance } from '../sales/PoBalance';
import { V40Register } from '../sales/V40Register';
import { ReviewDialog } from '../sales/SalesRegisterParts';
import { Confirm } from '../wms/WmsRegister';
import { DocumentsPanel } from '../generic/DocumentsPanel';
import type { PageSchema } from '../generic/engineApi';
import { V40Body } from './V40Body';
import { SPECS } from './v40Specs';
import { SALES_V40_IDS } from '../sales/salesV40Api';

type FieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'supplier'
  | 'item'
  | 'warehouse'
  | 'select'
  | 'check'
  | 'ref'
  | 'customer'
  | 'user'
  | 'lead'
  | 'leadSource'
  | 'project'
  | 'datetime';
export interface FieldCfg {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: [string, string][];
  /** type 'ref': the list endpoint of the document to pick */
  refPath?: string;
  /** type 'ref': the fields shown as the option text (default: number and status) */
  refLabel?: string[];
  /** line only: pre-filled value */
  def?: string;
  /** shown but never sent: numbers the server gives, or a stage that only Move Forward may change */
  readOnly?: boolean;
  /** optional text the user may empty on Edit: a blank is then sent as '' (the server clears it) */
  clearable?: boolean;
  /** greyed text inside an empty read-only field */
  placeholder?: string;
  /** header only: a heading drawn above this field, to group a long form */
  section?: string;
  /** picking a record here brings its references and lines into a new document ("source document") */
  loads?: 'pr' | 'rfq';
  /** a helper of the form only: never sent, and shown only while the record is new */
  transient?: boolean;
  /** a blank on Edit clears the stored value (sent as null) */
  nullable?: boolean;
  /** pre-filled with today's date on a new record */
  today?: boolean;
  /** the key of the saved record that holds the text of the chosen value */
  knownKey?: string;
}
/** Extra input for an action: asked in a small dialog first; `body` is always sent. */
export interface MoreExtra {
  ask?: { key: string; label: string; type: 'text' | 'number' }[];
  body?: Record<string, unknown>;
  /** hides the button when the record is past it (the server would refuse) */
  onlyIf?: (doc: Record<string, unknown>) => boolean;
  /** the action the signed-in user must hold on THIS page for the button to show (the same one the route checks) */
  need?: 'add' | 'edit' | 'delete' | 'submit' | 'post' | 'cancel';
}
export interface DocCfg {
  /** Procurement pages: the page id of a V40 spec (v40Specs.ts); the register then shows the V40 tabs and columns */
  pageId?: string;
  title: string;
  sub: string;
  path: string;
  add: string;
  columns: { key: string; label: string; fmt?: 'inr' | 'date' | 'pill' | 'num' | 'time' }[];
  header: FieldCfg[];
  lines?: FieldCfg[];
  post?: boolean;
  cancel?: boolean;
  /** a sub-list of a sales page (customer RFQs) that has no V40 tab view of its own */
  noV40?: boolean;
  /** show "Invite suppliers" on the detail dialog (RFQ) */
  invite?: boolean;
  /** show the "Delivery tracking" button (Purchase Orders, client requirement 1) */
  delivery?: boolean;
  /** extra verbs on the detail dialog: [verb, label, status the document must be in, needs a reason] */
  more?: [string, string, string, boolean, MoreExtra?][];
  /** CRM records stay editable in every stage except these (the server's own `canEdit` rule); others: Draft / Rejected only */
  noEditStatuses?: string[];
  /** the status in which the record can still be deleted from its pop-up (CRM records) */
  deleteStatus?: string;
  /** no approval chain: the pop-up offers "Submit for Approval", a handover to a department for review */
  review?: boolean;
  /** the pop-up lists every column once, with a dash for what is empty (not only what holds a value) */
  showAll?: boolean;
  /** the form offers "Multiple Product / Item Selection": pick several items and add them as lines at once */
  itemPicker?: boolean;
  /** each line is drawn as a block that wraps, so no field hides behind a sideways scroll */
  wrapLines?: boolean;
  /** line values with no field of their own that an Edit or a source document must not lose (links, service text) */
  keepLineKeys?: string[];
  /** extra read-only columns of the lines in the record view */
  detailLines?: { label: string; value: (line: Record<string, unknown>) => string }[];
  /** quotations: the totals show base amount, discount, freight and the landed cost */
  landedTotals?: boolean;
  /** a page's own buttons in the record view (BOM & Costing, Project) */
  extra?: (doc: Doc, actions: ActionSet, reload: () => void) => ReactNode;
}

/** Whether the record's status still allows Edit; mirrors the server rule of the same page. */
export const canEditStatus = (cfg: { noEditStatuses?: string[] }, status: string): boolean =>
  cfg.noEditStatuses ? !cfg.noEditStatuses.includes(status) : status === 'Draft' || status === 'Rejected';

const s = (v: unknown): string =>
  v === null || v === undefined
    ? ''
    : typeof v === 'object'
      ? JSON.stringify(v)
      : String(v as string | number | boolean);

function show(v: unknown, fmt?: string): string {
  if (fmt === 'inr') return inr(s(v));
  if (fmt === 'date') return dmy(s(v));
  if (fmt === 'time') {
    const d = new Date(s(v));
    return s(v) && !Number.isNaN(d.getTime())
      ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })
      : '—';
  }
  return s(v) || '—';
}

/** Lines with an overridden HSN/SAC that diverges from the item master carry a `hsnWarning`; surface it. */
function hsnWarningSuffix(d: Doc): string {
  const lines = Array.isArray(d.lines) ? (d.lines as Row[]) : [];
  const warnings = lines.map((l) => s(l.hsnWarning)).filter((w) => w !== '');
  return warnings.length ? ` — ${warnings.join(' ')}` : '';
}

/** What a picked item brings along, kept to the columns this document has (and `uom`, which every line carries). */
function ownColumns(lines: FieldCfg[] | undefined, extra: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(extra ?? {}).filter(([k]) => k === 'uom' || (lines ?? []).some((l) => l.key === k)));
}

export function DocPage({ cfg, actions }: { cfg: DocCfg; actions: ActionSet }) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Doc | 'new' | null>(null);
  const [viewing, setViewing] = useState<Doc | null>(null);
  const [error, setError] = useState('');
  const [tracking, setTracking] = useState(false);
  const procV40 = Boolean(useFrame()) && Boolean(cfg.pageId && SPECS[cfg.pageId]);
  const [procKey, setProcKey] = useState(0);
  const list = useLoad(
    () =>
      procV40
        ? Promise.resolve({ rows: [] as Doc[], meta: { page: 1, size: 20, total: 0 } })
        : listDocs(cfg.path, { page, size: 20, status, q }),
    [cfg.path, page, status, q, procV40],
  );
  const reloadAll = (): void => {
    list.reload();
    setProcKey((k) => k + 1);
  };
  // The shell ActionBar's "+ Add New" (GuardedPage, outside this component) only dispatches a global
  // event; open the same form our own header button opens when it's meant for this page.
  useEffect(() => {
    if (!cfg.pageId) return undefined;
    const handler = (e: Event) => {
      const ce = e as CustomEvent<{ pageId: string; handled: boolean }>;
      if (ce.detail?.pageId === cfg.pageId) {
        setEditing('new');
        ce.detail.handled = true;
      }
    };
    window.addEventListener('v40-add-record', handler);
    return () => window.removeEventListener('v40-add-record', handler);
  }, [cfg.pageId]);
  // CRM / Sales pages inside the V40 tab frame show the V40 columns of the open tab (sales/V40Register.tsx)
  const { pageId: routePage = '' } = useParams();
  const v40 = Boolean(useFrame()) && SALES_V40_IDS.has(routePage) && !cfg.noV40;

  async function open(row: Doc) {
    try {
      setViewing(await getDoc(cfg.path, row.id));
    } catch (e) {
      setError(toUiMessage(e));
    }
  }
  const rows = list.data?.rows ?? [];
  const extra = useExtraColumns(cfg.pageId ?? routePage, rows.map((r) => r.id), cfg.columns);
  return (
    <>
      <PageHead title={cfg.title} sub={cfg.sub}>
        {cfg.delivery ? (
          <button type="button" className="btn" onClick={() => setTracking(true)}>
            Delivery tracking
          </button>
        ) : null}
        {actions.add ? (
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            {v40 ? '＋ Add New' : cfg.add}
          </button>
        ) : null}
      </PageHead>
      <ErrorBox message={error || list.error} />
      {procV40 && cfg.pageId ? (
        <V40Body
          pageId={cfg.pageId}
          actions={actions}
          reloadKey={procKey}
          onView={(id) => void open({ id } as Doc)}
          onEdit={
            actions.edit
              ? (id) =>
                  void getDoc(cfg.path, id).then(
                    (d) => (canEditStatus(cfg, d.status) ? setEditing(d) : setViewing(d)),
                    (e: unknown) => setError(toUiMessage(e)),
                  )
              : undefined
          }
          onChanged={list.reload}
        />
      ) : (
        <V40Register
          pageId={cfg.noV40 ? '' : routePage}
          actions={actions}
          onOpen={(id) => void open({ id } as Doc)}
          onEdit={
            actions.edit
              ? (id) =>
                  void getDoc(cfg.path, id).then(
                    (d) => setEditing(d),
                    (e: unknown) => setError(toUiMessage(e)),
                  )
              : undefined
          }
          canEditRow={(st) => canEditStatus(cfg, st)}
          reloadKey={list.data}
          onChanged={list.reload}
          fallback={
            <>
              <div className="toolbar">
                <input
                  aria-label="Search by number"
                  placeholder="Search by number"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                />
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  {['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Posted', 'Cancelled'].map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
              </div>
              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Number</th>
                      {cfg.columns.map((c) => (
                        <th key={c.label}>{c.label}</th>
                      ))}
                      {extra.columns.map((c) => (
                        <th key={c.key}>{c.label}</th>
                      ))}
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && !list.loading ? (
                      <Empty cols={cfg.columns.length + extra.columns.length + 2}>
                        Nothing here yet. {actions.add ? `Click ${cfg.add}.` : ''}
                      </Empty>
                    ) : null}
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <button type="button" className="link" onClick={() => void open(r)}>
                            {s(r.number)}
                          </button>
                        </td>
                        {cfg.columns.map((c) => (
                          <td key={c.label}>{show(extra.fill(r, r.id)[c.key], c.fmt)}</td>
                        ))}
                        {extra.columns.map((c) => (
                          <td key={c.key}>{extra.cell(r.id, c.key)}</td>
                        ))}
                        <td>
                          <Pill>{r.status}</Pill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager page={page} size={20} total={list.data?.meta.total ?? 0} onPage={setPage} />
            </>
          }
        />
      )}
      {tracking ? <DeliveryTracking onClose={() => setTracking(false)} /> : null}
      {editing ? (
        <DocForm
          cfg={cfg}
          doc={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            setEditing(null);
            toast(d.directSaveError ? `${s(d.number)}: ${s(d.directSaveError)}` : `Saved ${s(d.number)}${hsnWarningSuffix(d)}`);
            reloadAll();
          }}
        />
      ) : null}
      {viewing ? (
        <DocDetail
          cfg={cfg}
          doc={viewing}
          actions={actions}
          onClose={() => setViewing(null)}
          onEdit={() => {
            setEditing(viewing);
            setViewing(null);
          }}
          onChanged={(d, msg) => {
            setViewing(d);
            toast(msg);
            reloadAll();
          }}
          onDeleted={() => {
            setViewing(null);
            reloadAll();
          }}
        />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ form
/** Type-ahead picker over a server search (Phase 36): replaces the full-list dropdown that was capped at 30 rows. */
export function LookupCombo<T extends { id: string }>({
  id,
  value,
  search,
  label,
  onPick,
  known,
}: {
  id: string;
  value: string;
  search: (q: string) => Promise<T[]>;
  label: (r: T) => string;
  onPick: (r: T | null) => void;
  /** the text of the value the form already knows (a record outside the first page of the search) */
  known?: string | undefined;
}) {
  const [picked, setPicked] = useState<{ value: string; label: string } | null>(null);
  useEffect(() => {
    if (!value) {
      setPicked(null);
      return;
    }
    if (picked?.value === value) return;
    if (known) {
      setPicked({ value, label: known });
      return;
    }
    let live = true;
    void search('')
      .then((rows) => {
        const hit = rows.find((r) => r.id === value);
        if (live) setPicked({ value, label: hit ? label(hit) : 'Selected record' });
      })
      .catch(() => {
        if (live) setPicked({ value, label: 'Selected record' });
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Combobox
      id={id}
      value={picked}
      placeholder="Type to search…"
      search={async (q) => (await search(q)).map((r) => ({ value: r.id, label: label(r) }))}
      onPick={(o) => {
        if (!o) {
          onPick(null);
          return;
        }
        void search(o.label.split(' · ')[0] ?? '').then((rows) => {
          const hit = rows.find((r) => r.id === o.value);
          setPicked(o);
          onPick(hit ?? ({ id: o.value } as T));
        });
      }}
    />
  );
}

function Input({
  f,
  value,
  onChange,
  error,
  idSuffix = '',
  known,
}: {
  f: FieldCfg;
  value: string;
  onChange: (v: string, extra?: Record<string, string>) => void;
  error?: string | undefined;
  /** item fields: the label of the picked item */
  known?: string | undefined;
  /** Makes the element id unique per line (every line used the same id before - labels and screen readers broke). */
  idSuffix?: string;
}) {
  const warehouses = useLoad<Ref[]>(
    () => (f.type === 'warehouse' ? lookupWarehouses() : Promise.resolve([])),
    [f.type],
  );
  const refs = useLoad<Option[]>(
    () =>
      f.type === 'ref' && f.refPath
        ? listDocs(f.refPath, { size: 100 }).then((r) =>
            r.rows.map((d) => ({
              id: d.id,
              label: f.refLabel
                ? f.refLabel.map((k) => s((d as Row)[k])).filter(Boolean).join(' · ')
                : `${s(d.number)} · ${d.status}`,
            })),
          )
        : Promise.resolve([]),
    [f.type, f.refPath, f.refLabel],
  );
  const people = useLoad<Person[]>(
    () => (f.type === 'user' ? lookupSalespeople() : Promise.resolve([])),
    [f.type],
  );
  // the lead sources come as one short list (their endpoint takes no paging)
  const sources = useLoad<Option[]>(
    () =>
      f.type === 'leadSource'
        ? getJson<{ id: string; name: string; status?: string }[]>('/crm/sources').then((rows) =>
            rows.map((r) => ({ id: r.id, label: r.status && r.status !== 'ACTIVE' ? `${r.name} (switched off)` : r.name })),
          )
        : Promise.resolve([]),
    [f.type],
  );
  const navigate = useNavigate();
  const fid = `f-${f.key}${idSuffix}`;
  const common = { 'aria-invalid': error ? true : undefined, id: fid };
  let control;
  if (f.type === 'supplier')
    control = (
      <LookupCombo<Option>
        id={fid}
        value={value}
        known={known}
        search={lookupSuppliers}
        label={(o) => o.label}
        onPick={(o) => onChange(o?.id ?? '')}
      />
    );
  else if (f.type === 'customer')
    control = (
      <LookupCombo<Option>
        id={fid}
        value={value}
        search={lookupCustomers}
        label={(o) => o.label}
        onPick={(o) => onChange(o?.id ?? '')}
      />
    );
  else if (f.type === 'lead')
    control = (
      <LookupCombo<Option>
        id={fid}
        value={value}
        search={lookupLeads}
        label={(o) => o.label}
        onPick={(o) => onChange(o?.id ?? '')}
      />
    );
  else if (f.type === 'leadSource')
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a source…</option>
        {(sources.data ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  else if (f.type === 'user')
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{f.key === 'ownerId' && f.label === 'Organizer' ? 'Choose an organizer…' : 'Choose a salesperson…'}</option>
        {(f.label === 'Organizer' ? (people.data ?? []) : salesOnly(people.data ?? [], value)).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  else if (f.type === 'project')
    control = (
      <div className="doc-project-row">
        <input
          {...common}
          type="text"
          placeholder="e.g. PRJ-2026-001"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
        />
        <button
          type="button"
          className="btn sm"
          onClick={() =>
            navigate(
              value.trim()
                ? `/m/project-global-history?project=${encodeURIComponent(value.trim())}`
                : '/m/project-global-history',
            )
          }
        >
          Load Project History
        </button>
      </div>
    );
  else if (f.readOnly)
    control = (
      <input {...common} type="text" readOnly disabled value={value} placeholder={f.placeholder ?? ''} />
    );
  else if (f.type === 'warehouse')
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a warehouse…</option>
        {(warehouses.data ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.code} · {o.name}
          </option>
        ))}
      </select>
    );
  else if (f.type === 'item')
    control = (
      <LookupCombo<Ref>
        id={fid}
        value={value}
        known={known}
        search={lookupItems}
        label={(o) => `${o.code} · ${o.name}`}
        onPick={(o) =>
          onChange(o?.id ?? '', o ? { uom: o.uom ?? '', unit: o.uom ?? '', hsnSac: o.hsnSac ?? '', gstPct: o.gstPct ?? '' } : {})
        }
      />
    );
  else if (f.type === 'ref')
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>
        {/* a saved value that is no longer offered (an order closed since) stays selected */}
        {value && !(refs.data ?? []).some((o) => o.id === value) ? <option value={value}>{known ?? 'Current selection'}</option> : null}
        {(refs.data ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  else if (f.type === 'select')
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        {(f.options ?? []).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    );
  else if (f.type === 'check')
    control = (
      <input
        {...common}
        type="checkbox"
        checked={value === 'true'}
        onChange={(e) => onChange(e.target.checked ? 'true' : 'false')}
      />
    );
  else
    control = (
      <input
        {...common}
        type={
          f.type === 'datetime' ? 'datetime-local' : f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'
        }
        step={f.type === 'number' ? 'any' : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  return (
    <div className={f.type === 'check' ? 'field field-check' : 'field'}>
      <label htmlFor={fid}>
        {f.label}
        {f.required ? ' *' : ''}
      </label>
      {control}
      {f.type === 'project' ? (
        <small className="muted">
          Same number in every department: the project links this record across Sales, Purchase, Production and Finance.
        </small>
      ) : null}
      {error ? <span className="field-error">{error}</span> : null}
    </div>
  );
}

/** Display-only sums for the form (the API stays the owner of tax rules and the final split). */
export function docTotals(
  lines: Record<string, string>[],
): { taxable: number; gst: number; total: number; priced: number } | null {
  let taxable = 0;
  let gst = 0;
  let priced = 0;
  for (const l of lines) {
    const qty = Number(l.qty);
    const rate = Number(l.rate);
    if (!Number.isFinite(qty) || !Number.isFinite(rate) || l.rate === '' || l.qty === '') continue;
    const disc = Number(l.discountPct) || 0;
    const base = qty * rate * (1 - disc / 100);
    taxable += base;
    gst += (base * (Number(l.gstPct) || 0)) / 100;
    priced += 1;
  }
  return priced ? { taxable, gst, total: taxable + gst, priced } : null;
}

function TotalsPanel({
  lines,
  landed,
  customerId,
}: {
  lines: Record<string, string>[];
  landed?: { freight: number } | undefined;
  customerId?: string | undefined;
}) {
  const t = docTotals(lines);
  // sales documents: CGST + SGST or IGST by the customer's place of supply; otherwise one GST line
  const tax = useLoad<boolean | null>(
    () => (customerId ? getJson<{ intra: boolean | null }>(`/sales/gst-type?customerId=${customerId}`).then((r) => r.intra) : Promise.resolve(null)),
    [customerId],
  );
  const intra = customerId && !tax.loading && !tax.error ? tax.data : null;
  if (!t) return null;
  const half = t.gst / 2;
  if (landed) {
    const base = docTotals(lines.map((l) => ({ ...l, discountPct: '0' })))?.taxable ?? 0;
    const total = t.total + landed.freight;
    return (
      <div className="ui-totals" role="group" aria-label="Totals">
        {(
          [
            ['Base amount', base],
            ['Discount', base - t.taxable],
            ['Taxable value', t.taxable],
            ['GST', t.gst],
            ['Freight', landed.freight],
          ] as const
        ).map(([label, amount]) => (
          <div key={label}>
            <span>{label}</span>
            <b>₹ {formatINR(amount)}</b>
          </div>
        ))}
        <div className="grand">
          <span>Landed cost</span>
          <b>₹ {formatINR(total)}</b>
        </div>
        <p>{amountInWords(Math.round(total * 100) / 100)}</p>
      </div>
    );
  }
  return (
    <div className="ui-totals" role="group" aria-label="Totals">
      <div>
        <span>Taxable value</span>
        <b>₹ {formatINR(t.taxable)}</b>
      </div>
      {(intra === true
        ? ([['CGST', half], ['SGST', half]] as const)
        : ([[intra === false ? 'IGST' : 'GST', t.gst]] as const)
      ).map(([label, amount]) => (
        <div key={label}>
          <span>{label}</span>
          <b>₹ {formatINR(amount)}</b>
        </div>
      ))}
      <div className="grand">
        <span>Grand total</span>
        <b>₹ {formatINR(t.total)}</b>
      </div>
      <p>{amountInWords(Math.round(t.total * 100) / 100)}</p>
      <small>
        {t.priced < lines.length
          ? 'Lines with no rate use the price list and are added on save. '
          : ''}
        The CGST / SGST or IGST split is final on save, by place of supply.
      </small>
    </div>
  );
}

/** A line nothing has been entered on yet. */
const untouched = (fields: FieldCfg[], l: Record<string, string>): boolean =>
  fields.every((f) => (l[f.key] ?? '') === (f.def ?? ''));

/** "Multiple Product / Item Selection": search, tick several items, add them as lines. */
function ItemPicker({ onAdd, onBlank, onClear }: { onAdd: (items: Ref[]) => void; onBlank: () => void; onClear: () => void }) {
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const found = useLoad<Ref[]>(() => lookupItems(q), [q]);
  const items = found.data ?? [];
  const picked = items.filter((i) => chosen.includes(i.id));
  return (
    <section className="doc-picker" aria-label="Multiple Product / Item Selection">
      <div className="doc-picker-head">
        <div>
          <b>Multiple Product / Item Selection</b>
          <small className="muted">Choose one or more items (Ctrl or Shift for several), add them, then fill quantity, rate and GST.</small>
        </div>
        <button type="button" className="btn sm" onClick={onBlank}>
          ＋ Blank Item
        </button>
        <button type="button" className="btn sm" onClick={onClear}>
          Clear Items
        </button>
      </div>
      <input aria-label="Search products or materials" placeholder="Search products / materials…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="doc-picker-row">
        <select
          multiple
          size={6}
          aria-label="Products / Materials"
          value={chosen}
          onChange={(e) => setChosen(Array.from(e.target.selectedOptions, (o) => o.value))}
        >
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.code} · {i.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn sm primary"
          disabled={picked.length === 0}
          title={picked.length === 0 ? 'Choose items in the list first.' : undefined}
          onClick={() => {
            onAdd(picked);
            setChosen([]);
          }}
        >
          Add Selected
        </button>
      </div>
      {items.length === 0 && !found.loading ? <small className="muted">No item matches this search.</small> : null}
    </section>
  );
}

const INT_KEYS = ['leadDays', 'rating', 'probability', 'durationMin', 'score', 'wPrice', 'wLead', 'wQuality'];

/** ISO instant -> the "YYYY-MM-DDTHH:mm" value of a datetime-local input, in the browser's time zone. */
function localInput(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function toBody(
  fields: FieldCfg[],
  vals: Record<string, string>,
  editing = false,
  keepRelation = false,
): Row {
  const out: Row = {};
  for (const f of fields) {
    if (f.readOnly) continue;
    const v = vals[f.key] ?? '';
    if (f.type === 'datetime') {
      const d = new Date(v);
      if (v !== '' && !Number.isNaN(d.getTime())) out[f.key] = d.toISOString();
      continue;
    }
    if (f.type === 'check') {
      out[f.key] = v === 'true';
      continue;
    }
    if (f.transient) continue;
    if (v === '') {
      if (editing && f.nullable) out[f.key] = null;
      else if (editing && f.clearable && !(f.type === 'lead' && keepRelation))
        out[f.key] = f.type === 'lead' || f.type === 'ref' || f.type === 'leadSource' ? null : '';
      continue;
    }
    if (f.type === 'lead') out.relatedType = 'LEAD';
    out[f.key] = f.type === 'number' && INT_KEYS.includes(f.key) ? Number(v) : v;
  }
  return out;
}

export function DocForm({
  cfg,
  doc,
  onClose,
  onSaved,
}: {
  cfg: DocCfg;
  doc: Doc | null;
  onClose: () => void;
  onSaved: (d: Doc) => void;
}) {
  const initial = (fields: FieldCfg[], src: Row | null): Record<string, string> => {
    const o: Record<string, string> = {};
    for (const f of fields)
      o[f.key] = src
        ? f.type === 'datetime'
          ? localInput(s(src[f.key]))
          : f.type === 'lead' && src.relatedType !== 'LEAD'
            ? ''
            : s(src[f.key])
        : f.today
          ? todayIso()
          : f.type === 'date' && f.key.toLowerCase().includes('date') && !f.def
            ? ''
            : (f.def ?? '');
    return o;
  };
  const [head, setHead] = useState(() => {
    const o = initial(cfg.header, doc);
    return doc
      ? o
      : {
          ...o,
          ...(cfg.header.some((h) => h.key === 'invoiceDate') ? { invoiceDate: todayIso() } : {}),
        };
  });
  const [lines, setLines] = useState<Record<string, string>[]>(() =>
    cfg.lines
      ? doc && Array.isArray(doc.lines) && doc.lines.length
        ? (doc.lines as Row[]).map((l) => ({
            ...initial(cfg.lines ?? [], l),
            id: s(l.id),
            // the item's own code and name, so the picker shows it even when it is not among the first search results
            _item: s(l.itemLabel) || [s(l.itemCode), s(l.itemName)].filter(Boolean).join(' · '),
          }))
        : [initial(cfg.lines, null)]
      : [],
  );
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const { pageId: routePage = '' } = useParams();
  const extra = useExtraFields(cfg.pageId ?? routePage, doc?.id, [...cfg.header, ...(cfg.lines ?? [])].map((f) => f.label));

  const [sourceNote, setSourceNote] = useState('');
  /** The line values that link a line to its source; they leave with the item when another item is chosen. */
  const LINKS = ['prLineId', 'rfqLineId', 'contractLineId'];
  const kept = (l: Record<string, string>): Row => {
    const saved = (Array.isArray(doc?.lines) ? (doc.lines as Row[]) : []).find((x) => s(x.id) === l.id && s(x.itemId) === (l.itemId ?? ''));
    return Object.fromEntries(
      (cfg.keepLineKeys ?? [])
        .map((k) => [k, l[k] || saved?.[k]] as const)
        .filter(([k, v]) => v !== undefined && v !== null && v !== '' && !cfg.lines?.some((f) => f.key === k)),
    );
  };

  /** "Source document": its references go into the header and its product lines into the line list. */
  async function loadSource(kind: 'pr' | 'rfq', id: string) {
    setSourceNote('');
    try {
      const src = await getJson<{ number: string; header: Row; lines: Row[] }>(`/scm/source/${kind}/${id}`);
      setHead((h) => {
        const next = { ...h };
        for (const f of cfg.header) {
          const v = src.header[f.key];
          if (!f.transient && !f.readOnly && v !== null && v !== undefined && v !== '') next[f.key] = s(v);
        }
        return next;
      });
      const brought = src.lines.map((x) => {
        const line: Record<string, string> = {
          ...initial(cfg.lines ?? [], null),
          itemId: s(x.itemId),
          _item: [s(x.itemCode), s(x.itemName)].filter(Boolean).join(' · '),
        };
        const take = (key: string, from: unknown) => {
          if (from !== null && from !== undefined && from !== '' && cfg.lines?.some((f) => f.key === key)) line[key] = s(from);
        };
        take('uom', x.uom);
        take('qty', x.qty);
        take('hsnSac', x.hsnSac);
        take('estRate', x.estRate);
        take('rate', x.estRate);
        take('requiredDate', x.requiredDate);
        take('deliveryDate', x.requiredDate);
        for (const k of cfg.keepLineKeys ?? []) if (x[k] !== null && x[k] !== undefined) line[k] = s(x[k]);
        return line;
      });
      if (brought.length === 0) return setSourceNote(`${src.number} has nothing left to bring over.`);
      if (lines.every((l) => untouched(cfg.lines ?? [], l))) {
        setLines(brought);
        setSourceNote(`${brought.length} line${brought.length === 1 ? '' : 's'} loaded from ${src.number}.`);
      } else setSourceNote(`Your lines are kept. Press "Clear Items" and choose ${src.number} again to load its lines.`);
    } catch (e) {
      setSourceNote(toUiMessage(e));
    }
  }

  async function save() {
    setBusy(true);
    setMsg('');
    setFields({});
    try {
      const body: Row = {
        ...toBody(
          cfg.header,
          head,
          doc !== null,
          !!doc && !!doc.relatedType && doc.relatedType !== 'LEAD',
        ),
      };
      if (cfg.lines) {
        body.lines = lines.map((l) => ({
          ...kept(l),
          ...toBody(cfg.lines ?? [], l),
          ...(l.id ? { id: l.id } : {}),
        }));
      }
      const saved = doc
        ? await updateDoc(cfg.path, doc.id, doc.version, body)
        : await createDoc(cfg.path, body);
      if (doc) await extra.save(doc.id);
      onSaved(saved);
    } catch (e) {
      const u = toUiError(e);
      // A field the form cannot highlight (a line total, a hidden key) must still be named: the banner alone used to say
      // "Please fix the highlighted fields" while nothing was highlighted (QA BUG-01).
      const shown = (k: string): boolean =>
        cfg.header.some((f) => f.key === k) ||
        (/^lines\.\d+\./.test(k) && !!cfg.lines?.some((f) => k.endsWith(`.${f.key}`)));
      const labelOf = (k: string): string => {
        const m = /^lines\.(\d+)\.(.+)$/.exec(k);
        if (m) return `Line ${Number(m[1]) + 1} ${cfg.lines?.find((f) => f.key === m[2])?.label ?? m[2]}`;
        return cfg.header.find((f) => f.key === k)?.label ?? k;
      };
      const hidden = Object.entries(u.fields).filter(([k, m]) => !shown(k) && m.trim() !== '');
      setMsg(
        hidden.length > 0
          ? `${u.message} ${hidden.map(([k, m]) => `${labelOf(k)}: ${m}`).join(' ')}`
          : u.message,
      );
      setFields(u.fields);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={doc ? `Edit ${s(doc.number)}` : cfg.add.replace('＋ ', '')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : ['/sales/quotations', '/scm/purchaseinvoice'].includes(cfg.path) ? 'Save' : 'Save draft'}
          </button>
        </>
      }
    >
      <ErrorBox message={msg} />
      <div className="form-grid">
        {cfg.header.map((f) => (
          <Fragment key={f.key}>
            {f.section ? <h3 className="doc-section">{f.section}</h3> : null}
            {f.transient && doc ? null : (
              <Input
                f={f}
                value={head[f.key] ?? ''}
                error={fields[f.key]}
                known={f.knownKey && doc && head[f.key] === s(doc[f.key]) ? s(doc[f.knownKey]) || undefined : undefined}
                onChange={(v) => {
                  setHead((h) => ({ ...h, [f.key]: v }));
                  if (f.loads && v && !doc) void loadSource(f.loads, v);
                }}
              />
            )}
          </Fragment>
        ))}
      </div>
      {extra.node}
      {sourceNote ? <p className="muted" role="status">{sourceNote}</p> : null}
      {cfg.lines ? (
        <>
          <h3>Lines</h3>
          {cfg.itemPicker ? (
            <ItemPicker
              onBlank={() => setLines((ls) => [...ls, initial(cfg.lines ?? [], null)])}
              onClear={() => setLines([initial(cfg.lines ?? [], null)])}
              onAdd={(items) =>
                setLines((ls) => [
                  ...ls.filter((l) => !untouched(cfg.lines ?? [], l)),
                  ...items.map((o) => ({
                    ...initial(cfg.lines ?? [], null),
                    itemId: o.id,
                    _item: `${o.code} · ${o.name}`,
                    ...ownColumns(cfg.lines, { uom: o.uom ?? '', unit: o.uom ?? '', hsnSac: o.hsnSac ?? '', gstPct: o.gstPct ?? '' }),
                  })),
                ])
              }
            />
          ) : null}
          {cfg.wrapLines ? (
            <div className="doc-lines">
              {lines.map((l, i) => (
                <fieldset className="doc-line" key={l.id || i}>
                  <legend>Line {i + 1}</legend>
                  <div className="doc-line-grid">
                    {cfg.lines?.map((f) => (
                      <Input
                        key={f.key}
                        f={f}
                        idSuffix={`-l${i}`}
                        known={f.type === 'item' ? l._item : undefined}
                        value={l[f.key] ?? ''}
                        error={fields[`lines.${i}.${f.key}`]}
                        onChange={(v, extra) =>
                          setLines((ls) =>
                            ls.map((x, j) =>
                              j === i
                              ? {
                                  ...(f.type === 'item' ? (Object.fromEntries(Object.entries(x).filter(([k]) => !LINKS.includes(k))) as Record<string, string>) : x),
                                  [f.key]: v,
                                  ...(f.type === 'item' ? { _item: '' } : {}),
                                  ...ownColumns(cfg.lines, extra),
                                }
                              : x,
                            ),
                          )
                        }
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn sm danger"
                    disabled={lines.length === 1}
                    title={lines.length === 1 ? 'A document needs at least one line.' : undefined}
                    onClick={() => setLines((ls) => ls.filter((_x, j) => j !== i))}
                  >
                    Remove
                  </button>
                </fieldset>
              ))}
            </div>
          ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {cfg.lines.map((f) => (
                    <th key={f.key}>{f.label}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.id || i}>
                    {cfg.lines?.map((f) => (
                      <td key={f.key}>
                        <Input
                          f={{ ...f, label: f.label }}
                          idSuffix={`-l${i}`}
                          value={l[f.key] ?? ''}
                          error={fields[`lines.${i}.${f.key}`]}
                          onChange={(v, extra) =>
                            setLines((ls) =>
                              ls.map((x, j) =>
                                j === i ? { ...x, [f.key]: v, ...ownColumns(cfg.lines, extra) } : x,
                              ),
                            )
                          }
                        />
                      </td>
                    ))}
                    <td>
                      <button
                        type="button"
                        className="btn sm danger"
                        disabled={lines.length === 1}
                        title={lines.length === 1 ? 'A document needs at least one line.' : undefined}
                        onClick={() => setLines((ls) => ls.filter((_x, j) => j !== i))}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          <button
            type="button"
            className="btn sm"
            onClick={() => setLines((ls) => [...ls, initial(cfg.lines ?? [], null)])}
          >
            ＋ Add line
          </button>
          <TotalsPanel
            lines={lines}
            landed={cfg.landedTotals ? { freight: Number(head.freight) || 0 } : undefined}
            customerId={head.customerId || undefined}
          />
        </>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ detail
/** V40 record bar on a document: Move Forward, Industry PDF, Word, Email, History (Phase 36 C3). */
export function RecordBar({ doc, canEdit, pageId: forPage }: { doc: Doc; canEdit: boolean; pageId?: string }) {
  const { pageId: routePage = '' } = useParams();
  const pageId = forPage ?? routePage;
  const toast = useToast();
  const [dlg, setDlg] = useState<'move' | 'email' | 'history' | 'docs' | 'preview' | null>(null);
  const docNo = s(doc.number);
  async function download(kind: 'standard' | 'word' | 'excel', ext: string) {
    try {
      saveFile(await docsMailApi.print(pageId, doc.id, kind), `${docNo || 'document'}.${ext}`);
    } catch (e) {
      toast(toUiMessage(e));
    }
  }
  return (
    <>
      <button type="button" className="btn" onClick={() => setDlg('move')}>
        Move Forward
      </button>
      {pageId === 'sales-invoices' ? (
        <button type="button" className="btn" onClick={() => setDlg('preview')}>
          Preview invoice
        </button>
      ) : null}
      <button type="button" className="btn" onClick={() => void download('standard', 'pdf')}>
        Industry PDF
      </button>
      <button type="button" className="btn" onClick={() => void download('word', 'docx')}>
        Word
      </button>
      <button type="button" className="btn" onClick={() => void download('excel', 'xlsx')}>
        Excel
      </button>
      <button type="button" className="btn" onClick={() => setDlg('email')}>
        Email
      </button>
      <button type="button" className="btn" onClick={() => setDlg('history')}>
        History
      </button>
      <button type="button" className="btn" onClick={() => setDlg('docs')}>
        Documents
      </button>
      {dlg === 'preview' ? <InvoicePreview invoiceId={doc.id} number={docNo} onClose={() => setDlg(null)} /> : null}
      {dlg === 'docs' ? (
        <Modal
          title={`Documents · ${docNo}`}
          onClose={() => setDlg(null)}
          footer={
            <button type="button" className="btn" onClick={() => setDlg(null)}>
              Close
            </button>
          }
        >
          <DocumentsPanel
            schema={{ pageId } as unknown as PageSchema}
            row={{ id: doc.id, code: docNo, status: s(doc.status) }}
            canEdit={canEdit}
            onChanged={() => undefined}
          />
        </Modal>
      ) : null}
      {dlg === 'move' ? (
        <MoveForwardDialog
          docType={pageId}
          docId={doc.id}
          docNo={docNo}
          onClose={() => setDlg(null)}
          onMoved={() => setDlg(null)}
        />
      ) : null}
      {dlg === 'email' ? (
        <EmailDocDialog docType={pageId} docId={doc.id} onClose={() => setDlg(null)} />
      ) : null}
      {dlg === 'history' ? (
        <HistoryDrawer docType={pageId} docId={doc.id} title={docNo} onClose={() => setDlg(null)} />
      ) : null}
    </>
  );
}

function DocDetail({
  cfg,
  doc,
  actions,
  onClose,
  onEdit,
  onChanged,
  onDeleted,
}: {
  cfg: DocCfg;
  doc: Doc;
  actions: ActionSet;
  onClose: () => void;
  onEdit: () => void;
  onChanged: (d: Doc, msg: string) => void;
  onDeleted: () => void;
}) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { pageId: routePage = '' } = useParams();
  const [asking, setAsking] = useState<{ name: string; label: string; extra: MoreExtra } | null>(
    null,
  );
  const lines = (Array.isArray(doc.lines) ? doc.lines : []) as Row[];
  const editable = doc.status === 'Draft' || doc.status === 'Rejected';

  // The shell ActionBar's "Submit Approval" only dispatches a global event; reuse the same submit this
  // modal's own Submit button runs when the event is for the document currently open here.
  useEffect(() => {
    if (!cfg.pageId || !editable || !actions.submit) return undefined;
    const handler = (e: Event) => {
      const ce = e as CustomEvent<{ pageId: string; recordId: string | null; handled: boolean }>;
      if (ce.detail?.pageId === cfg.pageId && (!ce.detail.recordId || ce.detail.recordId === doc.id)) {
        ce.detail.handled = true;
        void run('submit', 'Submitted', {}, true);
      }
    };
    window.addEventListener('v40-submit-record', handler);
    return () => window.removeEventListener('v40-submit-record', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.pageId, editable, actions.submit, doc.id]);

  const remove = (): void => {
    setBusy(true);
    deleteDoc(cfg.path, doc.id, doc.version)
      .then(onDeleted)
      .catch((e: unknown) => setMsg(toUiMessage(e)))
      .finally(() => setBusy(false));
  };

  async function run(name: string, label: string, body: unknown = {}, withVersion = false) {
    setBusy(true);
    setMsg('');
    try {
      await verb(cfg.path, doc.id, name, body, withVersion ? doc.version : undefined);
      onChanged(await getDoc(cfg.path, doc.id), `${label}: ${s(doc.number)}`);
    } catch (e) {
      setMsg(toUiMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`${cfg.title} ${s(doc.number)}`}
      sub={s(doc.supplierName) || s(doc.customerName)}
      onClose={onClose}
      footer={
        <>
          <RecordBar doc={doc} canEdit={actions.edit} />
          {cfg.extra?.(doc, actions, () => void getDoc(cfg.path, doc.id).then((d) => onChanged(d, `Updated: ${s(d.number)}`)))}
          {canEditStatus(cfg, String(doc.status)) && actions.edit ? (
            <button type="button" className="btn" onClick={onEdit}>
              Edit
            </button>
          ) : null}
          {actions.delete && ((editable && doc.status === 'Draft') || (cfg.deleteStatus !== undefined && doc.status === cfg.deleteStatus)) ? (
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() => (cfg.deleteStatus ? setConfirmDelete(true) : remove())}
            >
              Delete
            </button>
          ) : null}
          {cfg.review && actions.submit ? (
            <button type="button" className="btn primary" onClick={() => setReviewing(true)}>
              Submit for Approval
            </button>
          ) : null}
          {editable && actions.submit ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void run('submit', 'Submitted', {}, true)}
            >
              Submit
            </button>
          ) : null}
          {cfg.post && doc.status === 'Approved' && actions.post ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void run('post', 'Posted')}
            >
              Post
            </button>
          ) : null}
          {(cfg.more ?? [])
            .filter(
              ([, , st, , extra]) =>
                st.split(',').includes(doc.status) &&
                (!extra?.need || actions[extra.need]) &&
                (!extra?.onlyIf || extra.onlyIf(doc as unknown as Record<string, unknown>)),
            )
            .map(([name, label, , needsReason, extra]) => (
              <button
                key={`${name}-${label}`}
                type="button"
                className="btn"
                disabled={busy || (needsReason && reason.trim().length < 5)}
                title={
                  needsReason && reason.trim().length < 5
                    ? 'Type a reason of at least 5 letters first'
                    : undefined
                }
                onClick={() =>
                  extra?.ask
                    ? setAsking({ name, label, extra })
                    : void run(name, label, {
                        ...(extra?.body ?? {}),
                        ...(needsReason ? { reason } : {}),
                      })
                }
              >
                {label}
              </button>
            ))}
          {cfg.cancel && doc.status === 'Posted' && actions.cancel ? (
            <button
              type="button"
              className="btn danger"
              disabled={busy || reason.trim().length < 5}
              title={
                reason.trim().length < 5 ? 'Type a reason of at least 5 letters first' : undefined
              }
              onClick={() => void run('cancel', 'Cancelled', { reason })}
            >
              Cancel document
            </button>
          ) : null}
        </>
      }
    >
      <ErrorBox message={msg} />
      <p>
        <Pill>{doc.status}</Pill>
      </p>
      <WorkflowStrip docType={cfg.pageId} docId={doc.id} />
      <dl className="kv">
        {cfg.columns.map((c) => (
          <div key={c.label}>
            <dt>{c.label}</dt>
            <dd>{show(doc[c.key], c.fmt)}</dd>
          </div>
        ))}
        {/* a purchase made for a customer's order */}
        {s(doc.salesOrderNo) && !(Array.isArray(doc.references) && (doc.references as { label: string }[]).some((r) => r.label === 'Sales Order')) ? (
          <div>
            <dt>Customer PO</dt>
            <dd>{[s(doc.customerPoNo), s(doc.salesOrderNo)].filter(Boolean).join(' · ')}</dd>
          </div>
        ) : null}
        {/* names behind the references, sent by the server */}
        {(Array.isArray(doc.references) ? (doc.references as { label: string; value: string; fmt?: string }[]) : []).map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>{show(r.value, r.fmt)}</dd>
          </div>
        ))}
        {/* the other things typed on the entry form, once they hold a value */}
        {cfg.header
          .filter((f) => !cfg.showAll && !f.readOnly && !f.transient && (f.type === 'text' || f.type === 'date' || f.type === 'number') && !cfg.columns.some((c) => c.key === f.key) && s(doc[f.key]) !== '')
          .filter((f) => !(Array.isArray(doc.references) && (doc.references as { label: string }[]).some((r) => r.label === f.label)))
          .map((f) => (
            <div key={f.key}>
              <dt>{f.label}</dt>
              <dd>{show(doc[f.key], f.type === 'date' ? 'date' : undefined)}</dd>
            </div>
          ))}
      </dl>
      {lines.length > 0 && cfg.lines ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                {cfg.lines.map((f) => (
                  <th key={f.key}>{f.label.replace(/\s*\(blank[^)]*\)/i, '')}</th>
                ))}
                {cfg.detailLines?.map((c) => <th key={c.label}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={s(l.id)}>
                  <td>{s(l.lineNo)}</td>
                  {cfg.lines?.map((f) => (
                    <td key={f.key}>
                      {f.type === 'date' ? show(l[f.key], 'date') : (f.type === 'item' ? s(l.itemLabel) || s(l.itemCode) : '') || s(l[f.key]) || '—'}
                    </td>
                  ))}
                  {cfg.detailLines?.map((c) => <td key={c.label}>{c.value(l) || '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {cfg.pageId === 'sales-orders' ? <PoBalance orderId={doc.id} version={doc.version} /> : null}
      {cfg.invite ? <InviteBox cfg={cfg} doc={doc} onChanged={onChanged} /> : null}
      {confirmDelete ? (
        <Confirm
          title={`Delete ${s(doc.number)}?`}
          text="It leaves every list."
          action="Delete"
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            remove();
          }}
        />
      ) : null}
      {reviewing ? (
        <ReviewDialog pageId={routePage} id={doc.id} number={s(doc.number)} onClose={() => setReviewing(false)} onDone={() => setReviewing(false)} />
      ) : null}
      {asking ? (
        <AskDialog
          title={asking.label}
          fields={asking.extra.ask ?? []}
          onClose={() => setAsking(null)}
          onOk={(vals) => {
            const a = asking;
            setAsking(null);
            void run(a.name, a.label, { ...(a.extra.body ?? {}), ...vals });
          }}
        />
      ) : null}
      {(cfg.more?.some(([, , , r]) => r) || cfg.cancel) && doc.status !== 'Draft' ? (
        <div className="field">
          <label htmlFor="reason">Reason (for cancel / amend)</label>
          <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      ) : null}
    </Modal>
  );
}

function InviteBox({
  cfg,
  doc,
  onChanged,
}: {
  cfg: DocCfg;
  doc: Doc;
  onChanged: (d: Doc, msg: string) => void;
}) {
  const sup = useLoad<Option[]>(() => lookupSuppliers(), []);
  const [pick, setPick] = useState('');
  const [msg, setMsg] = useState('');
  return (
    <div className="field">
      <label htmlFor="invite">Invite a supplier</label>
      <ErrorBox message={msg} />
      <select id="invite" value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">Choose a supplier…</option>
        {(sup.data ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn sm"
        disabled={!pick}
        onClick={() => {
          setMsg('');
          verb(cfg.path, doc.id, 'invite', { supplierIds: [pick] })
            .then(async () => onChanged(await getDoc(cfg.path, doc.id), 'Supplier invited'))
            .catch((e: unknown) => setMsg(toUiMessage(e)));
        }}
      >
        Invite
      </button>
    </div>
  );
}

const DELIVERY_LABEL: Record<string, string> = {
  OPEN: 'Open',
  PARTLY_RECEIVED: 'Partly received',
  CLOSED: 'Closed',
  DELAYED: 'Delayed',
};
function DeliveryTracking({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState('');
  const rows = useLoad(() => listDocs<Row>('/scm/po-delivery', { size: 200, status }), [status]);
  return (
    <Modal
      title="Delivery tracking"
      sub="Every open purchase order line: delivery date, quantity received and what is still due."
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <ErrorBox message={rows.error} />
      <div className="toolbar">
        <select
          aria-label="Delivery status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All</option>
          {Object.entries(DELIVERY_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>PO</th>
              <th>Customer PO</th>
              <th>Supplier</th>
              <th>Material Grade</th>
              <th>Item</th>
              <th>Part no.</th>
              <th>PO date</th>
              <th>Lead days</th>
              <th>Delivery Date</th>
              <th>PO qty</th>
              <th>Received</th>
              <th>Balance</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(rows.data?.rows ?? []).length === 0 && !rows.loading ? (
              <Empty cols={13}>No open purchase order lines.</Empty>
            ) : null}
            {(rows.data?.rows ?? []).map((r) => (
              <tr key={s(r.id)} className={r.status === 'DELAYED' ? 'row-red' : undefined}>
                <td>{s(r.poNo)}</td>
                <td>{s(r.customerPoNo) || '—'}</td>
                <td>{s(r.supplierName)}</td>
                <td>{s(r.materialGrade) || s(r.itemCode)}</td>
                <td>{s(r.itemName)}</td>
                <td>{s(r.partNo) || '—'}</td>
                <td>{dmy(s(r.poDate))}</td>
                <td>{s(r.leadDays) || '—'}</td>
                <td>{dmy(s(r.expectedDate))}</td>
                <td>{s(r.poQty)}</td>
                <td>{s(r.receivedQty)}</td>
                <td>{s(r.balanceQty)}</td>
                <td>
                  <Pill>{DELIVERY_LABEL[s(r.status)] ?? s(r.status)}</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function AskDialog({
  title,
  fields,
  onClose,
  onOk,
}: {
  title: string;
  fields: { key: string; label: string; type: 'text' | 'number' }[];
  onClose: () => void;
  onOk: (vals: Record<string, string>) => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const ready = fields.every((f) => (vals[f.key] ?? '').trim().length > 0);
  return (
    <Modal
      title={title}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!ready}
            onClick={() => onOk(vals)}
          >
            OK
          </button>
        </>
      }
    >
      {fields.map((f) => (
        <div className="field" key={f.key}>
          <label htmlFor={`ask-${f.key}`}>{f.label} *</label>
          <input
            id={`ask-${f.key}`}
            type={f.type === 'number' ? 'number' : 'text'}
            value={vals[f.key] ?? ''}
            onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}
          />
        </div>
      ))}
    </Modal>
  );
}
