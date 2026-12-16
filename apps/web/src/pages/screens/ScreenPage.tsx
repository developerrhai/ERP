// Phase 22 §7: list (table + pager) -> row click opens a drawer. One screen for every page served by
// GET /screens/:pageId. Never shows a made-up number; with no rows it shows the empty state.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActionBar } from '../../components/ActionBar';
import { Drawer } from '../../components/Drawer';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { useExtraColumns } from '../../components/ExtraFields';
import { ScreenFormModal } from './ScreenFormModal';
import { MoveForwardDialog } from '../../components/MoveForward';
import { RecordActions as DocButtons } from '../../components/workspace/RecordActions';
import { ShelfBinsPanel } from './ShelfBinsPanel';
import { DetailSections } from './DetailSections';
import { ApiError } from '../../lib/api';
import { projectsApi } from '../../lib/projectsApi';
import {
  deleteRow,
  getScreenRecord,
  listScreen,
  type ColType,
  type RecordActions,
  type ScreenColumn,
  type ScreenPage as ScreenData,
  type ScreenRow,
} from '../../lib/screensApi';
import type { ActionSet } from '../../types';
import { dmy, ErrorBox, inr, PageHead, Pill } from '../finance/shared';

const NOT_BUILT =
  'Records on this screen are calculated or created on other screens, so they are not typed in here.';
const NO_FORM: Readonly<Record<string, string>> = {
  '＋ Add': NOT_BUILT,
  Edit: NOT_BUILT,
  Delete: NOT_BUILT,
  'Submit Approval': NOT_BUILT,
};

/** Screens whose records have a print layout, so a row offers Email / PDF / Word / Excel / Docs beside Move Forward. */
const PRINTABLE: ReadonlySet<string> = new Set(['qms-5why']);

export function formatCell(v: unknown, type: ColType): string {
  // only plain scalars are shown; anything else is "—" so a made-up value never reaches the screen
  const text =
    typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
  if (text === '') return '—';
  switch (type) {
    case 'money':
      return inr(text);
    case 'date':
    case 'datetime':
      return dmy(text);
    case 'pct':
      return `${Number(text)} %`;
    case 'num':
      return String(Number(text));
    case 'bool':
      return text === 'true' ? 'Yes' : 'No';
    default:
      return text;
  }
}

function Cell({ v, col }: { v: unknown; col: ScreenColumn }) {
  if (col.type === 'status' && typeof v === 'string' && v !== '') return <Pill>{v}</Pill>;
  return <>{formatCell(v, col.type)}</>;
}

/** "10,000+" when the server only has an estimate. */
export function totalLabel(total: number, estimate: boolean): string {
  return estimate ? '10,000+' : String(total);
}

interface Props {
  pageId: string;
  title: string;
  sub: string;
  actions: ActionSet;
}

interface OpenState {
  row: ScreenRow;
  rec?: RecordActions;
  fields?: ScreenColumn[];
  values?: Record<string, unknown>;
}

export function ScreenPage({ pageId, title, sub, actions }: Props) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<string | undefined>(undefined);
  const [stack, setStack] = useState<(string | null)[]>([null]); // cursor of each page shown so far
  const [data, setData] = useState<ScreenData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [open, setOpen] = useState<OpenState | null>(null);
  const [movingRow, setMovingRow] = useState<ScreenRow | null>(null);
  const [formMode, setFormMode] = useState<{ editId?: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState<ScreenRow | null>(null);
  const toast = useToast();
  const seq = useRef(0);
  const cursor = stack[stack.length - 1] ?? null;

  const load = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    setError('');
    try {
      const page = await listScreen(pageId, { q: query, sort, cursor });
      if (my !== seq.current) return;
      setData(page);
    } catch (e) {
      if (my !== seq.current) return;
      if (e instanceof ApiError && e.code === 'CURSOR_INVALID') {
        // silent restart + toast
        setNotice('The list changed, showing the latest.');
        setStack([null]);
        return;
      }
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [pageId, query, sort, cursor]);

  useEffect(() => {
    void load();
  }, [load]);

  const meta = data?.meta;
  const cols = meta?.columns ?? [];
  const rows = data?.data ?? [];
  const extra = useExtraColumns(pageId, rows.map((r) => r.id), cols);
  const size = meta?.limit ?? 25;
  const from = rows.length === 0 ? 0 : (stack.length - 1) * size + 1;
  const to = (stack.length - 1) * size + rows.length;

  const formDef = meta?.form ?? null;
  const blocked: Readonly<Record<string, string>> | undefined = formDef
    ? {
        ...(formDef.noEdit ? { Edit: formDef.noEdit } : {}),
        ...(formDef.noDelete ? { Delete: formDef.noDelete } : {}),
      }
    : NO_FORM;

  function onAction(label: string): boolean {
    if (!formDef) return false;
    if (label === '＋ Add') setFormMode({});
    else if (label === 'Edit' && open) setFormMode({ editId: open.row.id });
    else if (label === 'Delete' && open) setConfirmDelete(true);
    else if (label === 'Submit Approval' && open && pageId === 'proj-expenses') void submitRow(open.row).then(() => setOpen(null));
    else return false;
    return true;
  }
  // the record's code or number; else the first column (a screen may call it "case no"), never the stored id
  const docNoOf = (r?: ScreenRow | null): string =>
    String((r?.code ?? r?.number ?? (r && cols[0] ? r[cols[0].key] : null) ?? r?.id ?? '') as string);

  /** A project budget is saved as a draft and the project cannot be activated until somebody else approves it. */
  async function approveBudget(r: ScreenRow) {
    try {
      await projectsApi.approveBudget(r.id);
      toast('Budget approved. The project can now be activated.');
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not approve.');
    }
  }

  /** A Draft project expense is sent for approval from its row (the same Draft > Submit > Pending Approval path as other papers). */
  async function submitRow(r: ScreenRow) {
    try {
      await projectsApi.submitExpense(r.id);
      toast('Sent for approval.');
      await load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not send it for approval.');
    }
  }
  /** Bit 7 of the row mask: the caller may submit this row in its present state. */
  const mayShowSubmit = (r: ScreenRow): boolean => pageId === 'proj-expenses' && (r._a & (1 << 7)) !== 0;
  /** A paper that is a Draft, rejected, or waiting for approval cannot be moved to another department (H-03, H-04). */
  const mayMove = (r: ScreenRow): boolean => !['draft', 'rejected', 'returned', 'submitted', 'pending', 'pending approval', 'in approval'].includes(String(r.status ?? '').toLowerCase());

  /** View / Edit / Delete of one row (pages with an entry form of their own). */
  const ownButtons = (r: ScreenRow) => (
    <>
      {formDef ? (
        <>
          <button type="button" className="btn sm" aria-label={`View ${docNoOf(r)}`} onClick={() => void openRow(r)}>
            View
          </button>
          {actions.edit ? (
            <button
              type="button"
              className="btn sm"
              aria-label={`Edit ${docNoOf(r)}`}
              onClick={() => (formDef.noEdit ? toast(formDef.noEdit) : setFormMode({ editId: r.id }))}
            >
              Edit
            </button>
          ) : null}
          {actions.delete ? (
            <button
              type="button"
              className="btn sm danger"
              aria-label={`Delete ${docNoOf(r)}`}
              onClick={() => {
                if (formDef.noDelete) return toast(formDef.noDelete);
                setDeleting(r);
                setConfirmDelete(true);
              }}
            >
              Delete
            </button>
          ) : null}
        </>
      ) : null}
    </>
  );

  async function doDelete() {
    const target = deleting ?? open?.row;
    if (!target) return;
    try {
      await deleteRow(pageId, target.id);
      toast('Deleted.');
      setConfirmDelete(false);
      setDeleting(null);
      setOpen(null);
      await load();
    } catch (e) {
      setConfirmDelete(false);
      setDeleting(null);
      setError(e instanceof ApiError ? e.message : 'Could not delete.');
    }
  }

  async function openRow(row: ScreenRow) {
    setOpen({ row });
    try {
      const rec = await getScreenRecord(pageId, row.id);
      setOpen({ row, rec: rec.data.actions, fields: rec.fields, values: rec.data });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not open this record.');
      setOpen(null);
    }
  }

  return (
    <>
      <PageHead title={title} sub={sub} />
      <ActionBar actions={actions} record={open?.rec ?? null} blocked={blocked} onAction={onAction} pageId={pageId} recordId={open?.row.id ?? null} docNo={docNoOf(open?.row)} />
      {notice ? (
        <div className="toast show" role="status">
          {notice}
        </div>
      ) : null}
      <ErrorBox message={error} />
      <form
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          setStack([null]);
          setQuery(q.trim());
        }}
      >
        <label>
          <span className="sr-only">Search</span>
          <input type="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {meta ? (
          <label>
            <span className="sr-only">Sort by</span>
            <select
              value={sort ?? meta.sort}
              onChange={(e) => {
                setStack([null]);
                setSort(e.target.value);
              }}
            >
              {meta.sorts.flatMap((s) => [
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')} ↑
                </option>,
                <option key={`-${s}`} value={`-${s}`}>
                  {s.replace(/_/g, ' ')} ↓
                </option>,
              ])}
            </select>
          </label>
        ) : null}
        <button type="submit" className="btn sm">
          Search
        </button>
        {formDef && actions.add ? (
          <button type="button" className="btn primary screen-add" onClick={() => setFormMode({})}>
            {`＋ Add ${String(meta?.things ?? 'record').replace(/s$/, '')}`}
          </button>
        ) : null}
      </form>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.key}>{c.label}</th>
              ))}
              {extra.columns.map((c) => (
                <th key={c.key}>{c.label}</th>
              ))}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr className="empty-row">
                <td colSpan={cols.length + extra.columns.length + 1}>Loading…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr className="empty-row">
                <td colSpan={cols.length + extra.columns.length + 1}>
                  {query
                    ? `No ${meta?.things ?? 'records'} match your search.`
                    : `No ${meta?.things ?? 'records'} yet. Press ＋ Add to create the first one.`}
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => void openRow(r)}>
                  {cols.map((c) => (
                    <td key={c.key}>
                      <Cell v={extra.fill(r, r.id)[c.key]} col={c} />
                    </td>
                  ))}
                  {extra.columns.map((c) => (
                    <td key={c.key}>{extra.cell(r.id, c.key)}</td>
                  ))}
                  <td className="row-actions" onClick={(e) => e.stopPropagation()}>
                    {PRINTABLE.has(pageId) ? (
                      <DocButtons docType={pageId} id={r.id} number={docNoOf(r)} onChanged={() => void load()}>
                        {ownButtons(r)}
                      </DocButtons>
                    ) : (
                      <>
                        {ownButtons(r)}{' '}
                        {pageId === 'proj-budget' && actions.approve && (r.status === 'DRAFT' || r.status === 'PENDING') ? (
                          <>
                            <button type="button" className="btn sm primary" aria-label={`Approve ${docNoOf(r)}`} onClick={() => void approveBudget(r)}>
                              Approve
                            </button>{' '}
                          </>
                        ) : null}
                        {mayShowSubmit(r) ? (
                          <>
                            <button type="button" className="btn sm primary" aria-label={`Submit ${docNoOf(r)}`} onClick={() => void submitRow(r)}>
                              Submit
                            </button>{' '}
                          </>
                        ) : null}
                        {mayMove(r) ? (
                          <button
                            type="button"
                            className="btn sm primary"
                            aria-label={`Move Forward ${docNoOf(r) ?? ''}`.trim()}
                            title="Move this record to the next department"
                            onClick={() => setMovingRow(r)}
                          >
                            Move Forward
                          </button>
                        ) : null}
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {movingRow ? <MoveForwardDialog docType={pageId} docId={movingRow.id} docNo={docNoOf(movingRow)} onClose={() => setMovingRow(null)} onMoved={() => setMovingRow(null)} /> : null}
      <nav className="v8-pager" aria-label="Pagination">
        <span>
          Showing {from}–{to} of {meta ? totalLabel(meta.total, meta.totalIsEstimate) : '…'}
        </span>
        <div className="pages">
          <button
            type="button"
            className="v8-page"
            disabled={stack.length <= 1 || loading}
            title={stack.length <= 1 ? 'This is the first page.' : undefined}
            onClick={() => setStack((s) => s.slice(0, -1))}
          >
            Previous
          </button>
          <button
            type="button"
            className="v8-page"
            disabled={!meta?.hasMore || loading}
            title={meta?.hasMore ? undefined : 'This is the last page.'}
            onClick={() => {
              const next = meta?.nextCursor;
              if (next) setStack((s) => [...s, next]);
            }}
          >
            Next
          </button>
        </div>
      </nav>
      {open ? (
        <Drawer title={title} onClose={() => setOpen(null)}>
          {open.fields && open.values && PRINTABLE.has(pageId) ? (
            <div className="drawer-grid">
              {open.fields.map((f) => (
                <div className="v8-mini" key={f.key}>
                  <small>{f.label}</small>
                  <b>
                    <Cell v={open.values?.[f.key]} col={f} />
                  </b>
                </div>
              ))}
            </div>
          ) : open.fields && open.values ? (
            <dl className="kv">
              {open.fields.map((f) => (
                <div key={f.key}>
                  <dt>{f.label}</dt>
                  <dd>
                    <Cell v={open.values?.[f.key]} col={f} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p role="status">Loading…</p>
          )}
          <DetailSections pageId={pageId} id={open.row.id} />
          {pageId === 'wms-shelves' ? <ShelfBinsPanel shelfId={open.row.id} canEdit={actions.edit} /> : null}
          {PRINTABLE.has(pageId) ? (
            <div className="actions screen-record-actions">
              <DocButtons docType={pageId} id={open.row.id} number={docNoOf(open.row)} onChanged={() => void load()}>
                {formDef && actions.edit ? (
                  <button type="button" className="btn sm" onClick={() => (formDef.noEdit ? toast(formDef.noEdit) : onAction('Edit'))}>
                    Edit
                  </button>
                ) : null}
              </DocButtons>
            </div>
          ) : (
            <ActionBar actions={actions} record={open.rec ?? null} blocked={blocked} onAction={onAction} pageId={pageId} recordId={open.row.id} docNo={docNoOf(open.row)} />
          )}
        </Drawer>
      ) : null}
      {formMode && formDef ? (
        <ScreenFormModal
          pageId={pageId}
          form={formDef}
          {...(formMode.editId ? { editId: formMode.editId } : {})}
          onClose={() => setFormMode(null)}
          onSaved={() => {
            setFormMode(null);
            setOpen(null);
            setStack([null]);
            void load();
          }}
        />
      ) : null}
      {confirmDelete && (deleting ?? open) ? (
        <Modal
          title="Delete this record?"
          sub={formatCell((deleting ?? open?.row)?.[cols[0]?.key ?? 'id'], 'text')}
          size="sm"
          onClose={() => {
            setConfirmDelete(false);
            setDeleting(null);
          }}
          footer={
            <>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setConfirmDelete(false);
                  setDeleting(null);
                }}
              >
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={() => void doDelete()}>
                Delete
              </button>
            </>
          }
        >
          <p>This removes the record from the lists. It can be restored by an administrator.</p>
        </Modal>
      ) : null}
    </>
  );
}
