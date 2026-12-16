// Leave: apply, see balances, and (HR) approve or reject with a reason. Nobody can approve their own application.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { getSession } from '../../auth/session';
import { Field, SelectField } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { RejectDialog } from '../../components/RejectDialog';
import { useToast } from '../../components/Toast';
import { toUiError, toUiMessage, type UiError } from '../../lib/errors';
import {
  applyLeave,
  approveLeave,
  getEssDashboard,
  getHrEmployees,
  getLeaveApplications,
  getLeaveBalances,
  getLeaveTypes,
  rejectLeave,
  type DecisionMeta,
  type LeaveApplication,
  type LeaveBalance,
  type LeaveType,
} from '../../lib/hrApi';
import type { ActionSet } from '../../types';
import { dmy, Empty, ErrorBox, PageHead, Pill, todayIso } from '../finance/shared';
import { isOwnRecord, STATUS_TONE, statusText } from './decision';

interface Person {
  id: string;
  label: string;
}

const emptyForm = () => ({ leaveTypeId: '', startDate: todayIso(), endDate: todayIso(), halfDay: false, reason: '' });

export function HrLeavePage({ actions }: { actions?: ActionSet } = {}) {
  const toast = useToast();
  const userId = getSession().user?.id ?? '';
  const role = String(getSession().user?.role ?? '');
  const [people, setPeople] = useState<Person[]>([]);
  const [employeeId, setEmployeeId] = useState('');
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [rows, setRows] = useState<LeaveApplication[]>([]);
  const [meta, setMeta] = useState<DecisionMeta>({ canApprove: false, myEmployeeId: null });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formErr, setFormErr] = useState<UiError | null>(null);
  const [rejecting, setRejecting] = useState<LeaveApplication | null>(null);
  const forOthers = actions?.add ?? false;

  const loadList = useCallback(async () => {
    try {
      const res = await getLeaveApplications();
      setRows(res.rows);
      setMeta(res.meta);
    } catch (e) {
      setError(toUiMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Who can this person apply for? Their own employee record always; everybody for HR.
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
    void getLeaveTypes().then((t) => alive && setTypes(t), () => undefined);
    void loadList();
    return () => {
      alive = false;
    };
  }, [forOthers, loadList]);

  const loadBalances = useCallback((id: string) => {
    if (!id) return;
    void getLeaveBalances(id).then(setBalances, (e) => setError(toUiMessage(e)));
  }, []);
  useEffect(() => loadBalances(employeeId), [employeeId, loadBalances]);

  const refresh = async () => {
    await loadList();
    loadBalances(employeeId);
  };

  async function apply(e: FormEvent) {
    e.preventDefault();
    if (!employeeId || !form.leaveTypeId || !form.reason.trim()) {
      setFormErr({ message: 'Choose the employee and leave type, and write the reason.', fields: {}, code: 'LOCAL' });
      return;
    }
    setSaving(true);
    setFormErr(null);
    try {
      await applyLeave({
        employeeId,
        leaveTypeId: form.leaveTypeId,
        startDate: form.startDate,
        endDate: form.endDate,
        halfDayFirst: form.halfDay,
        reason: form.reason.trim(),
      });
      setApplying(false);
      setForm(emptyForm());
      toast('Leave application sent for approval.');
      await refresh();
    } catch (err) {
      setFormErr(toUiError(err));
    } finally {
      setSaving(false);
    }
  }

  async function approve(row: LeaveApplication) {
    setError('');
    try {
      await approveLeave(row.id);
      toast(`Leave of ${row.employeeName} approved.`);
      await refresh();
    } catch (err) {
      setError(toUiMessage(err));
    }
  }

  return (
    <>
      <PageHead title="Leave" sub="Apply for leave. HR approves it, or rejects it with a reason. Approved days are taken from the balance.">
        <button type="button" className="btn primary" disabled={people.length === 0} onClick={() => setApplying(true)}>
          + Apply Leave
        </button>
      </PageHead>

      <ErrorBox message={error} />
      {people.length === 0 && !loading ? (
        <p className="v8-sub">Your login is not linked to an employee record. Ask HR to link it, then you can apply for leave.</p>
      ) : null}

      {people.length > 1 ? (
        <div className="recordbar">
          <SelectField label="Employee" value={employeeId} onChange={setEmployeeId}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </SelectField>
        </div>
      ) : null}

      <div className="card table-wrap">
        <table aria-label="Leave balances">
          <thead>
            <tr>
              <th scope="col">Leave type</th>
              <th scope="col">Days left</th>
            </tr>
          </thead>
          <tbody>
            {balances.length === 0 ? (
              <Empty cols={2}>No balance to show.</Empty>
            ) : (
              balances.map((b) => (
                <tr key={b.leaveTypeId}>
                  <td>
                    {b.code} - {b.name}
                  </td>
                  <td>{Number(b.balance)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="card table-wrap">
        <table aria-label="Leave applications">
          <thead>
            <tr>
              <th scope="col">Employee</th>
              <th scope="col">Type</th>
              <th scope="col">From</th>
              <th scope="col">To</th>
              <th scope="col">Days</th>
              <th scope="col">Reason</th>
              <th scope="col">Status</th>
              <ExtraHead />
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <Empty cols={8}>{loading ? 'Loading applications…' : 'No leave applications yet.'}</Empty>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.empCode} - {r.employeeName}
                  </td>
                  <td>{r.leaveTypeCode}</td>
                  <td>{dmy(r.startDate)}</td>
                  <td>{dmy(r.endDate)}</td>
                  <td>{Number(r.days)}</td>
                  <td>{r.reason}</td>
                  <td>
                    <Pill tone={STATUS_TONE[r.status]}>{statusText(r.status)}</Pill>
                    {r.decidedBy ? <div className="v8-sub">by {r.decidedBy}</div> : null}
                    {r.decisionNote ? <div className="v8-sub">Reason: {r.decisionNote}</div> : null}
                  </td>
                  <ExtraCells id={r.id} />
                  <td className="row-actions">
                    {r.status !== 'PENDING_APPROVAL' ? null : !meta.canApprove ? (
                      <span className="v8-sub">Waiting for HR</span>
                    ) : isOwnRecord(r, userId, role) ? (
                      <span className="v8-sub">Your own: another approver decides</span>
                    ) : (
                      <>
                        <button type="button" className="btn success sm" onClick={() => void approve(r)}>
                          Approve
                        </button>
                        <button type="button" className="btn danger sm" onClick={() => setRejecting(r)}>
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

      {applying ? (
        <Modal
          size="sm"
          title="Apply for leave"
          onClose={() => setApplying(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setApplying(false)}>
                Close
              </button>
              <button type="submit" form="leave-form" className="btn primary" disabled={saving}>
                {saving ? 'Sending…' : 'Submit Application'}
              </button>
            </>
          }
        >
          <ErrorBox message={formErr?.message ?? ''} />
          <form id="leave-form" onSubmit={(e) => void apply(e)}>
            <SelectField label="Leave type *" value={form.leaveTypeId} onChange={(v) => setForm({ ...form, leaveTypeId: v })} error={formErr?.fields.leaveTypeId}>
              <option value="">Choose a leave type</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} - {t.name}
                </option>
              ))}
            </SelectField>
            <Field label="From date *" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} error={formErr?.fields.startDate} />
            <Field label="To date *" type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} error={formErr?.fields.endDate} />
            <label className="v8-sub">
              <input type="checkbox" checked={form.halfDay} onChange={(e) => setForm({ ...form, halfDay: e.target.checked })} /> First day is a half day
            </label>
            <Field label="Reason *" value={form.reason} maxLength={500} onChange={(e) => setForm({ ...form, reason: e.target.value })} error={formErr?.fields.reason} />
          </form>
        </Modal>
      ) : null}

      {rejecting ? (
        <RejectDialog
          title="Reject leave"
          sub={`${rejecting.empCode} - ${rejecting.employeeName}`}
          onClose={() => setRejecting(null)}
          onConfirm={async (reason) => {
            await rejectLeave(rejecting.id, reason);
            setRejecting(null);
            toast('Leave application rejected.');
            await refresh();
          }}
        />
      ) : null}
    </>
  );
}
