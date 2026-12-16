// Bank Reconciliation (fin-bankreco): import a statement, match its lines to ledger rows, post the entries the
// books are missing, and reconcile when the difference is exactly zero.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { FinV40 } from './FinV40';
import { useState, type FormEvent } from 'react';
import { Field, SelectField } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { toUiError } from '../../lib/errors';
import {
  createEntryFromLine,
  getStatement,
  importStatement,
  listAccounts,
  listBankAccounts,
  listStatements,
  matchLine,
  reconcileStatement,
  suggestions,
  unmatchLine,
} from '../../lib/financeApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { amt, dmy, Empty, ErrorBox, inr, PageHead, Pill } from './shared';

export function BankRecoPage({ actions }: { actions: ActionSet }) {
  const toast = useToast();
  const list = useLoad(listStatements, []);
  const [open, setOpen] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  return (
    <>
      <PageHead
        title="Bank Reconciliation"
        sub="Match your bank statement to the books until the difference is zero."
      >
        {actions.add ? (
          <button type="button" className="btn primary" onClick={() => setImporting(true)}>
            ＋ Import Statement
          </button>
        ) : null}
      </PageHead>
      <ErrorBox message={list.error} />
      <FinV40
        pageId="fin-bankreco"
        actions={actions}
        fallback={
          <>
            <div className="card table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Period</th>
                    <th scope="col" style={{ textAlign: 'right' }}>
                      Opening
                    </th>
                    <th scope="col" style={{ textAlign: 'right' }}>
                      Closing
                    </th>
                    <th scope="col">Status</th>
                    <ExtraHead />
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(list.data?.rows ?? []).map((s) => (
                    <tr key={s.id}>
                      <td>
                        {dmy(s.periodFrom)} to {dmy(s.periodTo)}
                      </td>
                      <td style={{ textAlign: 'right' }}>{inr(s.openingBalance)}</td>
                      <td style={{ textAlign: 'right' }}>{inr(s.closingBalance)}</td>
                      <td>
                        <Pill>{s.status}</Pill>
                      </td>
                      <ExtraCells id={s.id} />
                      <td>
                        <button type="button" className="btn sm" onClick={() => setOpen(s.id)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                  {list.data && list.data.rows.length === 0 ? (
                    <Empty cols={5}>No statements yet. Click ＋ Import Statement.</Empty>
                  ) : null}
                </tbody>
              </table>
            </div>
            {importing ? (
              <ImportForm
                onClose={() => setImporting(false)}
                onSaved={() => {
                  setImporting(false);
                  list.reload();
                  toast('Statement imported.');
                }}
              />
            ) : null}
            {open ? (
              <Workbench
                id={open}
                actions={actions}
                onClose={() => {
                  setOpen(null);
                  list.reload();
                }}
              />
            ) : null}
          </>
        }
      />
    </>
  );
}

/** 2026-11-27, 27-11-2026 or 27/11/2026 as 2026-11-27; anything else is left as typed so it can be reported. */
function isoOf(cell: string): string {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(cell);
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : cell.replace(/\//g, '-');
}

/** "₹59,000.00", "Rs. 500" or "500 Dr" as a plain number, with the Dr / Cr mark if there is one. */
function amountOf(cell: string): { value: string; mark: 'DR' | 'CR' | '' } {
  const mark = /\bdr\.?$/i.test(cell) ? 'DR' : /\bcr\.?$/i.test(cell) ? 'CR' : '';
  const value = cell.replace(/\b(dr|cr)\.?$/i, '').replace(/₹|rs\.?|inr|,|\s/gi, '');
  return { value: value === '-' ? '' : value, mark };
}

/** One row per line: copied from Excel (tabs), typed with commas, or spaced out in columns. */
function cellsOf(line: string): string[] {
  if (line.includes('\t')) return line.split('\t');
  if (/^[\d./-]+\s*,/.test(line)) {
    // commas separate the columns; an amount with its own commas has to be in "quotes"
    return (line.match(/("[^"]*"|[^,]*)(,|$)/g) ?? []).slice(0, line.endsWith(',') ? undefined : -1).map((c) => c.replace(/,$/, '').replace(/^\s*"|"\s*$/g, ''));
  }
  return line.split(/\s{2,}/);
}

/** date, description, reference, withdrawal, deposit. With only one amount, "Dr" or "Cr" after it says which it is. */
function parseCsv(text: string) {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
      const cells = cellsOf(l.replace(/^ +| +$/g, '')).map((c) => c.trim());
      const [date = '', description = '', refNo = '', fourth = '', fifth = ''] = cells;
      const first = amountOf(fourth);
      const second = amountOf(fifth);
      const oneAmount = cells.length === 4;
      const withdrawal = oneAmount ? (first.mark === 'DR' ? first.value : '') : first.value;
      const deposit = oneAmount ? (first.mark === 'CR' ? first.value : '') : second.value;
      return {
        txnDate: isoOf(date),
        description,
        refNo,
        withdrawal: withdrawal || undefined,
        deposit: deposit || undefined,
      };
    });
}

const LINE_HELP = 'date, description, reference, withdrawal, deposit (fill one of the two amounts, or write Dr / Cr after a single amount)';

/** Shows how the pasted rows were understood and whether they add up to the closing balance. */
function ReadBack({ text, opening, closing }: { text: string; opening: string; closing: string }) {
  const lines = parseCsv(text);
  if (lines.length === 0) return null;
  const sum = (key: 'withdrawal' | 'deposit'): number => lines.reduce((t, l) => t + (Number(l[key]) || 0), 0);
  const expected = Math.round((Number(opening || 0) + sum('deposit') - sum('withdrawal')) * 100) / 100;
  const balances = closing.trim() !== '' && Math.abs(expected - Number(closing)) < 0.005;
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Description</th>
              <th>Reference</th>
              <th>Withdrawal</th>
              <th>Deposit</th>
            </tr>
          </thead>
          <tbody>
            {lines.slice(0, 5).map((l, i) => (
              <tr key={i}>
                <td>{/^\d{4}-\d{2}-\d{2}$/.test(l.txnDate) ? dmy(l.txnDate) : `? ${l.txnDate}`}</td>
                <td>{l.description}</td>
                <td>{l.refNo}</td>
                <td>{l.withdrawal ?? ''}</td>
                <td>{l.deposit ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        {lines.length} line(s). Opening + deposits − withdrawals = {expected.toFixed(2)}
        {closing.trim() === '' ? '' : balances ? ', which matches the closing balance.' : `, but the closing balance entered is ${closing}. They must match.`}
      </p>
    </>
  );
}

function ImportForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const banks = useLoad(listBankAccounts, []);
  const [bankAccountId, setBank] = useState('');
  const [periodFrom, setFrom] = useState('');
  const [periodTo, setTo] = useState('');
  const [openingBalance, setOpening] = useState('');
  const [closingBalance, setClosing] = useState('');
  const [csv, setCsv] = useState('');
  const [err, setErr] = useState('');
  const [bad, setBad] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  /** What is wrong, field by field, before anything is sent (each one is shown in red under its box). */
  const localProblems = (): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!bankAccountId) out.bankAccountId = 'Choose the bank account.';
    if (!periodFrom) out.periodFrom = 'Pick the first date.';
    if (!periodTo) out.periodTo = 'Pick the last date.';
    const number = /^-?\d+(\.\d{1,2})?$/;
    if (!number.test(openingBalance.trim())) out.openingBalance = 'Enter an amount, for example 12500.00.';
    if (!number.test(closingBalance.trim())) out.closingBalance = 'Enter an amount, for example 12500.00.';
    const lines = parseCsv(csv);
    const wrong = lines.findIndex((l) => !/^\d{4}-\d{2}-\d{2}$/.test(l.txnDate) || (!l.withdrawal && !l.deposit));
    const outside = lines.findIndex((l) => periodFrom && periodTo && (l.txnDate < periodFrom || l.txnDate > periodTo));
    if (lines.length === 0) out.lines = 'Paste at least one line.';
    else if (wrong >= 0) out.lines = `Line ${wrong + 1} is not complete. Each line is: ${LINE_HELP}.`;
    else if (outside >= 0)
      out.lines = `Line ${outside + 1} is dated ${dmy(lines[outside]!.txnDate)}, outside the statement period ${dmy(periodFrom)} to ${dmy(periodTo)}.`;
    return out;
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problems = localProblems();
    setBad(problems);
    if (Object.keys(problems).length > 0) {
      setErr('Please fix the fields marked in red.');
      return;
    }
    setPending(true);
    setErr('');
    try {
      await importStatement({
        bankAccountId,
        periodFrom,
        periodTo,
        openingBalance,
        closingBalance,
        lines: parseCsv(csv),
      });
      onSaved();
    } catch (caught) {
      const u = toUiError(caught);
      const marked: Record<string, string> = {};
      for (const [key, message] of Object.entries(u.fields)) {
        const line = /^lines\.(\d+)/.exec(key);
        if (line) marked.lines = `Line ${Number(line[1]) + 1}: ${message}`;
        else marked[key] = message;
      }
      setBad(marked);
      setErr(u.message);
      setPending(false);
    }
  };
  return (
    <Modal
      title="Import bank statement"
      sub="Paste the rows from your bank sheet, or type one line per row."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="import-form" className="btn primary" disabled={pending}>
            {pending ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <form id="import-form" onSubmit={(e) => void submit(e)} noValidate>
        <ErrorBox message={err} />
        <SelectField label="Bank account *" value={bankAccountId} onChange={setBank} error={bad.bankAccountId}>
          <option value="">Choose…</option>
          {(banks.data ?? [])
            .filter((b) => b.kind === 'BANK')
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
        </SelectField>
        <div className="grid2">
          <Field
            label="From *"
            type="date"
            value={periodFrom}
            error={bad.periodFrom}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Field
            label="To *"
            type="date"
            value={periodTo}
            error={bad.periodTo}
            onChange={(e) => setTo(e.target.value)}
          />
          <Field
            label="Opening balance *"
            inputMode="decimal"
            value={openingBalance}
            error={bad.openingBalance}
            onChange={(e) => setOpening(e.target.value)}
          />
          <Field
            label="Closing balance *"
            inputMode="decimal"
            value={closingBalance}
            error={bad.closingBalance}
            onChange={(e) => setClosing(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="csv">Statement lines *</label>
          <textarea
            id="csv"
            rows={8}
            value={csv}
            aria-invalid={bad.lines ? true : undefined}
            onChange={(e) => setCsv(e.target.value)}
            placeholder={'05-11-2026, NEFT to vendor, UTR123, 5000.00,\n06-11-2026, Receipt from customer, UTR456, , 12000.00'}
          />
          <div className="hint">Order: {LINE_HELP}.</div>
          {bad.lines ? <span className="field-error">{bad.lines}</span> : null}
        </div>
        <ReadBack text={csv} opening={openingBalance} closing={closingBalance} />
      </form>
    </Modal>
  );
}

function Workbench({
  id,
  actions,
  onClose,
}: {
  id: string;
  actions: ActionSet;
  onClose: () => void;
}) {
  const toast = useToast();
  const { data, error, reload } = useLoad(
    async () => ({ detail: await getStatement(id), hints: await suggestions(id) }),
    [id],
  );
  const accounts = useLoad(() => listAccounts({ postable: true, size: 200 }), []);
  const [err, setErr] = useState('');
  const [counter, setCounter] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      if (ok) toast(ok);
      reload();
    } catch (e) {
      setErr(toUiError(e).message);
    } finally {
      setBusy(false);
    }
  };
  const d = data?.detail;
  const hint = (lineId: string) => data?.hints.find((h) => h.lineId === lineId)?.candidates[0];
  const open = d?.statement.status === 'Open';
  return (
    <Modal
      title="Reconcile statement"
      sub={d ? `${dmy(d.statement.periodFrom)} to ${dmy(d.statement.periodTo)}` : ''}
      onClose={onClose}
      footer={
        <>
          {d ? (
            <span
              className={d.proof.difference === '0.00' ? 'v8-sub' : 'field-error'}
              role="status"
            >
              Difference {inr(d.proof.difference)}
            </span>
          ) : null}
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          {open && d && actions.approve ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              title="Only possible when every line is matched and the difference is zero"
              onClick={() =>
                void run(() => reconcileStatement(id, d.statement.version), 'Statement reconciled.')
              }
            >
              Reconcile
            </button>
          ) : null}
        </>
      }
    >
      <ErrorBox message={error || err} />
      {d ? (
        <>
          <div className="kpis">
            <div className="kpi">
              <small>Books</small>
              <b>{inr(d.proof.bookBalance)}</b>
            </div>
            <div className="kpi">
              <small>Bank</small>
              <b>{inr(d.proof.statementClosing)}</b>
            </div>
            <div className="kpi">
              <small>Not cleared</small>
              <b>{inr(d.proof.unclearedBook)}</b>
            </div>
            <div className="kpi">
              <small>Not in books</small>
              <b>{inr(d.proof.unrecordedBank)}</b>
            </div>
          </div>
          {open && actions.add ? (
            <SelectField
              label="Account for entries the books are missing (bank charges, interest…)"
              value={counter}
              onChange={setCounter}
            >
              <option value="">Choose…</option>
              {(accounts.data?.rows ?? [])
                .filter((a) => !a.partyRequired)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
            </SelectField>
          ) : null}
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    Out
                  </th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    In
                  </th>
                  <th scope="col">Status</th>
                  <ExtraHead />
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => {
                  const h = hint(l.id);
                  return (
                    <tr key={l.id}>
                      <td>{dmy(l.txnDate)}</td>
                      <td>{l.description ?? l.refNo ?? '—'}</td>
                      <td style={{ textAlign: 'right' }}>{amt(l.withdrawal)}</td>
                      <td style={{ textAlign: 'right' }}>{amt(l.deposit)}</td>
                      <td>
                        <Pill>{l.matchStatus}</Pill>
                      </td>
                      <ExtraCells id={l.id} />
                      <td>
                        {open ? (
                          <div className="actions">
                            {l.matchStatus === 'Matched' ? (
                              <button
                                type="button"
                                className="btn sm"
                                disabled={busy}
                                onClick={() => void run(() => unmatchLine(id, l.id))}
                              >
                                Unmatch
                              </button>
                            ) : (
                              <>
                                {h ? (
                                  <button
                                    type="button"
                                    className="btn sm"
                                    disabled={busy}
                                    title={`${h.voucherNo} ${dmy(h.date)}`}
                                    onClick={() => void run(() => matchLine(id, l.id, h.glEntryId))}
                                  >
                                    Match {h.voucherNo}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="btn sm"
                                  disabled={busy || !counter}
                                  title={
                                    counter
                                      ? 'Post this entry and match it'
                                      : 'Choose an account above first'
                                  }
                                  onClick={() =>
                                    void run(
                                      () => createEntryFromLine(id, l.id, counter),
                                      'Entry posted and matched.',
                                    )
                                  }
                                >
                                  Post entry
                                </button>
                              </>
                            )}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </Modal>
  );
}
