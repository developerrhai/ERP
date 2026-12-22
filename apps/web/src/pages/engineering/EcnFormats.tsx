// Engineering > ECR / ECN: the two formats of the client's ACIL Excel sheets (Engineering / CDM report 12221, §2):
//   A. DN Tracker (Design Notification register): one DN number can change several child parts.
//   B. Drawing Revision Record (part list / revision control) with the change code MD / ML / NI.
// Both keep their rows in the generic record engine (pages eng-dn-tracker and eng-drawing-revision), so permissions,
// audit trail and documents work as everywhere else. View opens the sheet with the Excel's exact headers; Print / PDF.
import { useEffect, useMemo, useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { toUiError } from '../../lib/errors';
import { dotDate, escapeHtml, printSheet } from '../../lib/printSheet';
import { usePagePermissions } from '../../lib/usePagePermissions';
import { useLoad } from '../../lib/useLoad';
import { DocumentsPanel } from '../generic/DocumentsPanel';
import {
  createRecord,
  deleteRecord,
  getSchema,
  listRecords,
  updateRecord,
  type PageSchema,
  type RecordRow,
} from '../generic/engineApi';

interface Field {
  key: string;
  label: string;
  kind?: 'text' | 'date' | 'long' | 'select';
  options?: readonly string[];
  required?: boolean;
}

interface Format {
  pageId: string;
  /** the name on the tab and the sheet */
  title: string;
  /** fields shared by every child row (A: the DN number and date) */
  header: Field[];
  /** one line per child part */
  row: Field[];
  /** the exact column headers of the Excel sheet, left to right */
  headers: string[];
  /** the cells under those headers, for one row; `first` is true for the first row of its group */
  cells: (d: Record<string, unknown>, n: number, first: boolean) => (string | null)[];
  /** the key rows are grouped by (A: dnNumber) */
  groupKey?: string;
  noun: string;
  /** the title of the sheet (View / Print) */
  heading: (d: Record<string, unknown>) => string;
  /** the sentence under the title of the tab */
  blurb: string;
  /** the label of the last column */
  lastColumn: string;
  /** what a row is called in the delete box */
  rowName: (d: Record<string, unknown>) => string;
}

const DN_STATUS = ['Open', 'Closed', 'DN is implemented after stock consumption'] as const;
const CHANGE_CODES = ['MD', 'ML', 'NI'] as const;
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

export const DN_TRACKER: Format = {
  pageId: 'eng-dn-tracker',
  title: 'DN Tracker',
  noun: 'DN',
  heading: (d) => `DN Tracker — DN ${str(d.dnNumber)}${d.dnDate ? ` / ${dotDate(d.dnDate)}` : ''}`,
  blurb: 'Design Notification register. One DN number can carry several child parts.',
  lastColumn: 'View / Docs',
  rowName: (d) => `DN ${str(d.dnNumber)} · ${str(d.partName)}`,
  groupKey: 'dnNumber',
  header: [
    { key: 'dnNumber', label: 'DN Number', required: true },
    { key: 'dnDate', label: 'DN Date', kind: 'date' },
  ],
  row: [
    { key: 'partName', label: 'Part Name', required: true },
    { key: 'partNumber', label: 'Part Number', required: true },
    { key: 'customerDnCommDate', label: 'Customer DN Comm. Date', kind: 'date' },
    { key: 'shreeDnReplyDate', label: 'Shree DN Reply Date', kind: 'date' },
    { key: 'oldDrawingRevNo', label: 'OLD Drawing Rev No.' },
    { key: 'existingDrawingRevNo', label: 'Existing Drawing Rev No.' },
    { key: 'changeDescription', label: 'Change Description', kind: 'long' },
    { key: 'newDnChangeImplementedDate', label: 'New DN Change Implemented Date', kind: 'date' },
    { key: 'implementedPartCutOffSerialNo', label: 'Implemented Part Cut Off Serial No.' },
    { key: 'dnStatus', label: 'DN Status', kind: 'select', options: DN_STATUS },
    { key: 'remark', label: 'Remark' },
  ],
  headers: [
    'Sr. No.', 'DN Number / Date', 'Part Name', 'Part Number', 'Customer DN Comm. Date', 'Shree DN Reply Date',
    'OLD Drawing Rev No.', 'Existing Drawing Rev No.', 'Change Description', 'New DN Change Implemented Date',
    'Implemented Part Cut Off Serial No.', 'DN Status', 'Remark',
  ],
  cells: (d, n, first) => [
    String(n),
    first ? `${str(d.dnNumber)}${d.dnDate ? ` / ${dotDate(d.dnDate)}` : ''}` : null,
    str(d.partName), str(d.partNumber), dotDate(d.customerDnCommDate), dotDate(d.shreeDnReplyDate),
    str(d.oldDrawingRevNo), str(d.existingDrawingRevNo), str(d.changeDescription), dotDate(d.newDnChangeImplementedDate),
    str(d.implementedPartCutOffSerialNo), str(d.dnStatus), str(d.remark),
  ],
};

export const DRAWING_REVISION: Format = {
  pageId: 'eng-drawing-revision',
  title: 'Drawing Revision Record',
  noun: 'part',
  heading: () => 'Drawing Revision Record (Part List / Revision Control)',
  blurb: 'Part list with the current drawing revision, purchase impact and change code.',
  lastColumn: 'View Drawing',
  rowName: (d) => `${str(d.partItemNo)} · ${str(d.partNameItemDescription)}`,
  header: [],
  row: [
    { key: 'partItemNo', label: 'Part / Item No.', required: true },
    { key: 'partNameItemDescription', label: 'Part Name / Item Description', required: true },
    { key: 'currentDrawingRevEdition', label: 'Current Drawing Rev / Edition' },
    { key: 'purchaseImpact', label: 'Purchase Impact (Yes/No)', kind: 'select', options: ['Yes', 'No'] },
    { key: 'changeCode', label: 'Change Code (MD / ML / NI)', kind: 'select', options: CHANGE_CODES },
    { key: 'remarksKaizenIqprRef', label: 'Remarks / Kaizen / IQPR Ref', kind: 'long' },
  ],
  headers: [
    'Sr. No.', 'Part / Item No.', 'Part Name / Item Description', 'Current Drawing Rev / Edition',
    'Purchase Impact (Yes/No)', 'Change Code (MD / ML / NI)', 'Remarks / Kaizen / IQPR Ref',
  ],
  cells: (d, n) => [
    String(n), str(d.partItemNo), str(d.partNameItemDescription), str(d.currentDrawingRevEdition),
    str(d.purchaseImpact), str(d.changeCode), str(d.remarksKaizenIqprRef),
  ],
};

/** every row of the page, oldest first (the sheet's Sr. No. follows this order) */
async function loadAll(pageId: string): Promise<RecordRow[]> {
  const out: RecordRow[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const r = await listRecords(pageId, { page, size: 100, sort: 'createdAt' });
    out.push(...r.rows);
    if (out.length >= r.meta.total || r.rows.length === 0) break;
  }
  return out;
}

type Draft = Record<string, string>;
const blank = (fields: Field[]): Draft => Object.fromEntries(fields.map((f) => [f.key, '']));

export function FormatTab({ fmt }: { fmt: Format }) {
  const toast = useToast();
  const perms = usePagePermissions(fmt.pageId);
  const [tick, setTick] = useState(0);
  const load = useLoad(() => loadAll(fmt.pageId), [fmt.pageId, tick]);
  const rows = useMemo(() => {
    const all = load.data ?? [];
    if (!fmt.groupKey) return all;
    // child parts of one DN stay together, in the order the DNs were first entered
    const order = new Map<string, number>();
    all.forEach((r) => {
      const k = str(r.data[fmt.groupKey as string]);
      if (!order.has(k)) order.set(k, order.size);
    });
    return [...all].sort((a, b) => (order.get(str(a.data[fmt.groupKey as string])) ?? 0) - (order.get(str(b.data[fmt.groupKey as string])) ?? 0));
  }, [load.data, fmt.groupKey]);
  const [form, setForm] = useState<{ edit?: RecordRow; header?: Draft } | null>(null);
  const [view, setView] = useState<RecordRow | null>(null);
  const [docs, setDocs] = useState<RecordRow | null>(null);
  const [del, setDel] = useState<RecordRow | null>(null);
  const [search, setSearch] = useState('');
  const shown = rows.filter((r) => !search.trim() || JSON.stringify(r.data).toLowerCase().includes(search.trim().toLowerCase()));

  const spanOf = (r: RecordRow): number => (fmt.groupKey ? shown.filter((x) => x.data[fmt.groupKey as string] === r.data[fmt.groupKey as string]).length : 1);
  const isFirst = (r: RecordRow, i: number): boolean => !fmt.groupKey || i === 0 || shown[i - 1]?.data[fmt.groupKey as string] !== r.data[fmt.groupKey as string];
  const serial = (r: RecordRow): number => rows.findIndex((x) => x.id === r.id) + 1;

  async function remove(r: RecordRow): Promise<void> {
    try {
      await deleteRecord(fmt.pageId, r);
      toast('Row deleted.');
      setDel(null);
      setTick((n) => n + 1);
    } catch (e) {
      toast(toUiError(e).message);
    }
  }

  if (perms.loading) return <p className="v8-sub">Checking access…</p>;
  if (!perms.actions.view) return <p className="v8-sub">You do not have access to {fmt.title}.</p>;

  return (
    <div className="card">
      <div className="page-head">
        <div>
          <h3 style={{ margin: 0 }}>{fmt.title}</h3>
          <p className="muted">
            {fmt.blurb}
          </p>
        </div>
        <div className="actions">
          <input type="search" aria-label={`Search ${fmt.title}`} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
          {perms.actions.add ? (
            <button type="button" className="btn primary" onClick={() => setForm({})}>
              ＋ Add
            </button>
          ) : null}
        </div>
      </div>
      {load.error ? <ErrorMessage>{load.error}</ErrorMessage> : null}
      <div className="table-wrap">
        <table className="register-table">
          <thead>
            <tr>
              {fmt.headers.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
              <th scope="col">{fmt.lastColumn}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const first = isFirst(r, i);
              const cells = fmt.cells(r.data, serial(r), first);
              return (
                <tr key={r.id}>
                  {cells.map((c, ci) =>
                    c === null ? null : (
                      <td key={ci} rowSpan={ci === 1 && fmt.groupKey ? spanOf(r) : undefined}>
                        {c || '-'}
                      </td>
                    ),
                  )}
                  <td className="row-actions">
                    <button type="button" className="btn sm" onClick={() => setView(r)}>
                      View
                    </button>
                    <button type="button" className="btn sm" onClick={() => setDocs(r)}>
                      Docs
                    </button>
                    {perms.actions.edit ? (
                      <button type="button" className="btn sm" onClick={() => setForm({ edit: r })}>
                        Edit
                      </button>
                    ) : null}
                    {fmt.groupKey && perms.actions.add ? (
                      <button
                        type="button"
                        className="btn sm"
                        title="Add another row under the same header"
                        onClick={() => setForm({ header: Object.fromEntries(fmt.header.map((f) => [f.key, str(r.data[f.key])])) })}
                      >
                        ＋ Row
                      </button>
                    ) : null}
                    {perms.actions.delete ? (
                      <button type="button" className="btn sm danger" onClick={() => setDel(r)}>
                        Delete
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
            {load.data && shown.length === 0 ? (
              <tr>
                <td colSpan={fmt.headers.length + 1}>{search ? 'Nothing matches the search.' : `No ${fmt.title} entry yet. Use ＋ Add.`}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {form ? (
        <EntryForm
          fmt={fmt}
          {...(form.edit ? { edit: form.edit } : {})}
          {...(form.header ? { header: form.header } : {})}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            setTick((n) => n + 1);
          }}
        />
      ) : null}
      {view ? <SheetView fmt={fmt} rows={rows} current={view} onClose={() => setView(null)} /> : null}
      {docs ? <DocsModal fmt={fmt} row={docs} canEdit={perms.actions.edit} onClose={() => setDocs(null)} /> : null}
      {del ? (
        <Modal
          size="sm"
          title="Delete this row?"
          onClose={() => setDel(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDel(null)}>
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={() => void remove(del)}>
                Delete
              </button>
            </>
          }
        >
          <p>{fmt.rowName(del.data)}</p>
        </Modal>
      ) : null}
    </div>
  );
}

function FieldInput({ f, value, onChange, disabled }: { f: Field; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const id = `ecnf-${f.key}`;
  if (f.kind === 'select') {
    return (
      <select id={id} aria-label={f.label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose</option>
        {(f.options ?? []).map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  if (f.kind === 'long') return <textarea id={id} aria-label={f.label} rows={2} maxLength={2000} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  return <input id={id} aria-label={f.label} type={f.kind === 'date' ? 'date' : 'text'} maxLength={150} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
}

function EntryForm({ fmt, edit, header, onClose, onSaved }: { fmt: Format; edit?: RecordRow; header?: Draft; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [head, setHead] = useState<Draft>(() => {
    if (edit) return Object.fromEntries(fmt.header.map((f) => [f.key, str(edit.data[f.key])]));
    return { ...blank(fmt.header), ...(header ?? {}) };
  });
  const [lines, setLines] = useState<Draft[]>(() =>
    edit ? [Object.fromEntries(fmt.row.map((f) => [f.key, str(edit.data[f.key])]))] : [blank(fmt.row)],
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setLine = (i: number, key: string, v: string): void => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [key]: v } : l)));
  const fixedHeader = !!header && !edit;

  async function save(): Promise<void> {
    setError('');
    for (const f of fmt.header) if (f.required && !head[f.key]?.trim()) return setError(`Enter the ${f.label}.`);
    for (const [i, l] of lines.entries()) for (const f of fmt.row) if (f.required && !l[f.key]?.trim()) return setError(`Row ${i + 1}: enter the ${f.label}.`);
    setBusy(true);
    const failed: string[] = [];
    for (const [i, l] of lines.entries()) {
      const data: Record<string, unknown> = { ...head, ...l };
      for (const k of Object.keys(data)) if (data[k] === '') delete data[k];
      try {
        if (edit) await updateRecord(fmt.pageId, edit, { ...Object.fromEntries([...fmt.header, ...fmt.row].map((f) => [f.key, ''])), ...data });
        else await createRecord(fmt.pageId, data);
      } catch (e) {
        const ui = toUiError(e);
        failed.push(`Row ${i + 1}: ${Object.values(ui.fields).join(' ') || ui.message}`);
      }
    }
    setBusy(false);
    if (failed.length) {
      setError(failed.join(' '));
      if (failed.length < lines.length) onSaved();
      return;
    }
    toast(edit ? 'Saved.' : lines.length > 1 ? `${lines.length} rows saved.` : 'Saved.');
    onSaved();
  }

  return (
    <Modal
      title={edit ? `Edit ${fmt.title}` : `Add ${fmt.title}`}
      sub={fmt.groupKey ? `One ${fmt.noun} header, one or more rows.` : 'One part per row.'}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {fmt.header.length > 0 ? (
        <div className="form-grid">
          {fmt.header.map((f) => (
            <div className="field" key={f.key}>
              <label htmlFor={`ecnf-${f.key}`}>
                {f.label}
                {f.required ? ' *' : ''}
              </label>
              <FieldInput f={f} value={head[f.key] ?? ''} disabled={fixedHeader} onChange={(v) => setHead((h) => ({ ...h, [f.key]: v }))} />
            </div>
          ))}
        </div>
      ) : null}
      {lines.map((l, i) => (
        <fieldset key={i} className="card" style={{ margin: '8px 0', padding: 8 }}>
          <legend>{fmt.groupKey ? `${fmt.noun === 'DN' ? 'Child part' : 'Component'} ${i + 1}` : `Row ${i + 1}`}</legend>
          <div className="form-grid">
            {fmt.row.map((f) => (
              <div className={f.kind === 'long' ? 'field field-wide' : 'field'} key={f.key}>
                <label>
                  {f.label}
                  {f.required ? ' *' : ''}
                  <FieldInput f={f} value={l[f.key] ?? ''} onChange={(v) => setLine(i, f.key, v)} />
                </label>
              </div>
            ))}
          </div>
          {!edit && lines.length > 1 ? (
            <button type="button" className="btn sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
              Remove this row
            </button>
          ) : null}
        </fieldset>
      ))}
      {!edit ? (
        <button type="button" className="btn" onClick={() => setLines((ls) => [...ls, blank(fmt.row)])}>
          {fmt.groupKey ? (fmt.noun === 'DN' ? '＋ Add child part' : '＋ Add component') : '＋ Add row'}
        </button>
      ) : null}
    </Modal>
  );
}

/** The formatted sheet: the Excel's headers, then the rows of the DN (A) or the whole part list (B). */
function SheetView({ fmt, rows, current, onClose }: { fmt: Format; rows: RecordRow[]; current: RecordRow; onClose: () => void }) {
  const group = fmt.groupKey ? rows.filter((r) => r.data[fmt.groupKey as string] === current.data[fmt.groupKey as string]) : rows;
  const body = group.map((r, i) => {
    const n = fmt.groupKey ? i + 1 : rows.findIndex((x) => x.id === r.id) + 1;
    return { id: r.id, cells: fmt.cells(r.data, n, true) };
  });
  const heading = fmt.heading(current.data);

  const html = (): string =>
    `<h1>${escapeHtml(heading)}</h1><p>Sawant Group · printed ${escapeHtml(new Date().toLocaleDateString('en-GB'))}</p><table><thead><tr>${fmt.headers
      .map((h) => `<th>${escapeHtml(h)}</th>`)
      .join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.cells.map((c) => `<td>${escapeHtml(c ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

  return (
    <Modal
      title={heading}
      sub="Sheet in the layout of the Excel register"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn primary" onClick={() => printSheet(heading, html())}>
            Print / PDF
          </button>
        </>
      }
    >
      <div className="table-wrap">
        <table className="register-table" aria-label={heading}>
          <thead>
            <tr>
              {fmt.headers.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r) => (
              <tr key={r.id} style={!fmt.groupKey && r.id === current.id ? { background: '#fff8dc' } : undefined}>
                {r.cells.map((c, i) => (
                  <td key={i}>{c || '-'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function DocsModal({ fmt, row, canEdit, onClose }: { fmt: Format; row: RecordRow; canEdit: boolean; onClose: () => void }) {
  const [schema, setSchema] = useState<PageSchema | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void getSchema(fmt.pageId).then(setSchema, (e) => setError(toUiError(e).message));
  }, [fmt.pageId]);
  return (
    <Modal
      title={`Documents — ${fmt.rowName(row.data)}`}
      sub="Upload the drawing PDF / CAD and view it. A drawing is also filed in the Customer Drawing Master."
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {schema ? <DocumentsPanel schema={schema} row={row} canEdit={canEdit} defaultDocType="DRAWING" /> : <p className="v8-sub">Loading…</p>}
    </Modal>
  );
}

export const EBOM: Format = {
  pageId: 'eng-ebom',
  title: 'EBOM',
  noun: 'EBOM',
  groupKey: 'ebomNo',
  heading: (d) => `EBOM — ${str(d.ebomNo)} · ${str(d.assemblyPartNo)}`,
  blurb: 'Engineering bill of materials, as designed (costing is kept on hold). Approved EBOM feeds the MBOM.',
  lastColumn: 'View / Docs',
  rowName: (d) => `EBOM ${str(d.ebomNo)} · ${str(d.componentPartNo)}`,
  header: [
    { key: 'ebomNo', label: 'EBOM No.', required: true },
    { key: 'assemblyPartNo', label: 'Assembly Part No.', required: true },
    { key: 'assemblyDescription', label: 'Assembly Description' },
    { key: 'drawingNo', label: 'Drawing No.' },
    { key: 'drawingRevision', label: 'Drawing Revision' },
  ],
  row: [
    { key: 'componentPartNo', label: 'Component Part No.', required: true },
    { key: 'componentDescription', label: 'Component Description' },
    { key: 'materialGrade', label: 'Material Grade' },
    { key: 'quantity', label: 'Quantity' },
    { key: 'uom', label: 'UOM' },
    { key: 'remarks', label: 'Remarks' },
  ],
  headers: ['Sr. No.', 'EBOM No. / Assembly', 'Drawing No. / Rev', 'Component Part No.', 'Component Description', 'Material Grade', 'Quantity', 'UOM', 'Remarks'],
  cells: (d, n, first) => [
    String(n),
    first ? `${str(d.ebomNo)} / ${str(d.assemblyPartNo)}${d.assemblyDescription ? ` — ${str(d.assemblyDescription)}` : ''}` : null,
    [str(d.drawingNo), str(d.drawingRevision)].filter(Boolean).join(' / '),
    str(d.componentPartNo), str(d.componentDescription), str(d.materialGrade), str(d.quantity), str(d.uom), str(d.remarks),
  ],
};
