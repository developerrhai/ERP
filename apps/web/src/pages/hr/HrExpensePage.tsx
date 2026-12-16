// Expense claims: draft -> submit -> approve (posts the accounting entry) or reject with a reason.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { getSession } from '../../auth/session';
import { Field, SelectField } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { RejectDialog } from '../../components/RejectDialog';
import { useToast } from '../../components/Toast';
import { useAppContext } from '../../lib/context';
import { toUiError, toUiMessage, type UiError } from '../../lib/errors';
import {
  approveExpenseClaim,
  createExpenseClaim,
  getEssDashboard,
  getExpenseCategories,
  getExpenseClaims,
  getHrEmployees,
  rejectExpenseClaim,
  submitExpenseClaim,
  type DecisionMeta,
  type ExpenseCategory,
  type ExpenseClaim,
} from '../../lib/hrApi';
import type { ActionSet } from '../../types';
import { dmy, Empty, ErrorBox, inrExact, PageHead, Pill, todayIso } from '../finance/shared';
import { isOwnRecord, STATUS_TONE, statusText } from './decision';

interface Person {
  id: string;
  label: string;
}

const emptyForm = () => ({ title: '', claimDate: todayIso(), categoryId: '', amount: '', description: '' });

export function HrExpensePage({ actions }: { actions?: ActionSet } = {}) {
  const toast = useToast();
  const ctx = useAppContext().data;
  const unitId = ctx?.current.unitId ?? ctx?.units[0]?.id ?? '';
  const userId = getSession().user?.id ?? '';
  const role = String(getSession().user?.role ?? '');
  const [people, setPeople] = useState<Person[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [rows, setRows] = useState<ExpenseClaim[]>([]);
  const [meta, setMeta] = useState<DecisionMeta>({ canApprove: false, myEmployeeId: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formErr, setFormErr] = useState<UiError | null>(null);
  const [rejecting, setRejecting] = useState<ExpenseClaim | null>(null);
  const forOthers = actions?.add ?? false;

  const load = useCallback(async () => {
    try {
      const res = await getExpenseClaims();
      setRows(res.rows);
      setMeta(res.meta);
    } catch (e) {
      setError(toUiMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const mine = await getEssDashboard().catch(() => null);
      const all = forOthers ? await getHrEmployees({ size: 200 }).then((r) => r.rows, () => []) : [];
      const list: Person[] = all.map((e) => ({ id: e.id, label: `${e.empCode} - ${e.firstName} ${e.lastName}` }));
      if (mine && !list.some((p) => p.id === mine.id)) list.unshift({ id: mine.id, label: `${mine.empCode} - ${mine.firstName} ${mine.lastName} (you)` });
      if (!alive) return;
      setPeople(list);
      setEmployeeId((cur) => cur || mine?.id || list[0]?.id || '');
    })();
    void getExpenseCategories().then((c) => alive && setCategories(c), () => undefined);
    void load();
    return () => {
      alive = false;
    };
  }, [forOthers, load]);

  /** Runs one server step, then reloads; a refusal is shown above the table. */
  async function step(run: () => Promise<unknown>, done: string) {
    setError('');
    try {
      await run();
      toast(done);
      await load();
    } catch (e) {
      setError(toUiMessage(e));
    }
  }

  async function save(e: FormEvent, andSubmit: boolean) {
    e.preventDefault();
    if (!unitId) {
      setFormErr({ message: 'Choose a plant at the top of the screen first.', fields: {}, code: 'LOCAL' });
      return;
    }
    if (!employeeId || !form.categoryId || !form.title.trim() || !(Number(form.amount) > 0) || !form.description.trim()) {
      setFormErr({ message: 'Fill in the employee, title, category, amount and details.', fields: {}, code: 'LOCAL' });
      return;
    }
    setSaving(true);
    setFormErr(null);
    try {
      const created = await createExpenseClaim({
        employeeId,
        unitId,
        claimDate: form.claimDate,
        title: form.title.trim(),
        lines: [{ categoryId: form.categoryId, expenseDate: form.claimDate, amount: Number(form.amount), description: form.description.trim() }],
      });
      setOpen(false);
      setForm(emptyForm());
      if (andSubmit) await step(() => submitExpenseClaim(created.id), 'Claim sent for approval.');
      else {
        toast('Claim saved as a draft.');
        await load();
      }
    } catch (err) {
      setFormErr(toUiError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHead title="Expense Claims" sub="Draft → Submit → Approve or Reject. An approved claim is booked as money owed to the employee.">
        <button type="button" className="btn primary" disabled={people.length === 0} onClick={() => setOpen(true)}>
          + File Expense Claim
        </button>
      </PageHead>

      <ErrorBox message={error} />
      {people.length === 0 && !loading ? (
        <p className="v8-sub">Your login is not linked to an employee record. Ask HR to link it, then you can file a claim.</p>
      ) : null}

      <div className="card table-wrap">
        <table aria-label="Expense claims">
          <thead>
            <tr>
              <th scope="col">Claim No</th>
              <th scope="col">Employee</th>
              <th scope="col">Date</th>
              <th scope="col">Title</th>
              <th scope="col">Amount</th>
              <th scope="col">Status</th>
              <ExtraHead />
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <Empty cols={7}>{loading ? 'Loading claims…' : 'No expense claims yet.'}</Empty>
            ) : (
              rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.claimNo}</td>
                  <td>
                    {c.empCode} - {c.employeeName}
                  </td>
                  <td>{dmy(c.claimDate)}</td>
                  <td>{c.title}</td>
                  <td>{inrExact(c.totalAmount)}</td>
                  <td>
                    <Pill tone={STATUS_TONE[c.status]}>{statusText(c.status)}</Pill>
                    {c.decidedBy ? <div className="v8-sub">by {c.decidedBy}</div> : null}
                    {c.decisionNote ? <div className="v8-sub">Reason: {c.decisionNote}</div> : null}
                  </td>
                  <ExtraCells id={c.id} />
                  <td className="row-actions">
                    {c.status === 'DRAFT' && (meta.myEmployeeId === c.employeeId || actions?.submit) ? (
                      <button type="button" className="btn primary sm" onClick={() => void step(() => submitExpenseClaim(c.id), 'Claim sent for approval.')}>
                        Submit
                      </button>
                    ) : null}
                    {c.status !== 'PENDING_APPROVAL' ? null : !meta.canApprove ? (
                      <span className="v8-sub">Waiting for approval</span>
                    ) : isOwnRecord(c, userId, role) ? (
                      <span className="v8-sub">Your own: another approver decides</span>
                    ) : (
                      <>
                        <button type="button" className="btn success sm" onClick={() => void step(() => approveExpenseClaim(c.id), 'Claim approved and booked.')}>
                          Approve
                        </button>
                        <button type="button" className="btn danger sm" onClick={() => setRejecting(c)}>
                          Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {open ? (
        <Modal
          size="sm"
          title="New expense claim"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Close
              </button>
              <button type="button" className="btn" disabled={saving} onClick={(e) => void save(e as unknown as FormEvent, false)}>
                Save Draft
              </button>
              <button type="button" className="btn primary" disabled={saving} onClick={(e) => void save(e as unknown as FormEvent, true)}>
                Submit Claim
              </button>
            </>
          }
        >
          <ErrorBox message={formErr?.message ?? ''} />
          {people.length > 1 ? (
            <SelectField label="Employee *" value={employeeId} onChange={setEmployeeId}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </SelectField>
          ) : null}
          <Field label="Claim title *" value={form.title} maxLength={150} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Field label="Date *" type="date" value={form.claimDate} onChange={(e) => setForm({ ...form, claimDate: e.target.value })} />
          <SelectField label="Category *" value={form.categoryId} onChange={(v) => setForm({ ...form, categoryId: v })}>
            <option value="">Choose a category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <Field label="Amount (INR) *" type="number" step="0.01" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <Field label="Expense details *" value={form.description} maxLength={300} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Modal>
      ) : null}

      {rejecting ? (
        <RejectDialog
          title="Reject claim"
          sub={`${rejecting.claimNo} - ${rejecting.employeeName}`}
          onClose={() => setRejecting(null)}
          onConfirm={async (reason) => {
            await rejectExpenseClaim(rejecting.id, reason);
            setRejecting(null);
            toast('Claim rejected.');
            await load();
          }}
        />
      ) : null}
    </>
  );
}
