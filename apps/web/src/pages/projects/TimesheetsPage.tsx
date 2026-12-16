// apps/web/src/pages/projects/TimesheetsPage.tsx
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { EditExtras } from '../../components/ExtraFields';
import { useEffect, useLayoutEffect, useState } from 'react';
import { PageHead, Pill, dmy } from '../finance/shared';
import { projectsApi, type Project, type ProjectTimesheet } from '../../lib/projectsApi';
import { getEssDashboard } from '../../lib/hrApi';
import { toUiMessage } from '../../lib/errors';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { RejectDialog } from '../../components/RejectDialog';
import type { ActionSet } from '../../types';

interface FormLine {
  workDate: string;
  projectId: string;
  hours: string;
  description: string;
}
const blankLine = (date = ''): FormLine => ({ workDate: date, projectId: '', hours: '8', description: '' });

/** The Monday of the week that contains the date (ISO yyyy-mm-dd). */
function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Add a weekly timesheet, or correct a Draft / Rejected one: the week, then one line per day and project. */
function TimesheetForm({
  editing,
  employeeId,
  projects,
  onClose,
  onSaved,
}: {
  editing: ProjectTimesheet | null;
  employeeId: string;
  projects: Project[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [week, setWeek] = useState(editing ? String(editing.week_start_date).slice(0, 10) : mondayOf(new Date().toISOString().slice(0, 10)));
  const [lines, setLines] = useState<FormLine[]>([blankLine(week)]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    void projectsApi.getTimesheet(editing.id).then(
      (full) =>
        setLines(
          (full.lines ?? []).map((l: any) => ({
            workDate: String(l.work_date ?? l.workDate).slice(0, 10),
            projectId: String(l.project_id ?? l.projectId),
            hours: String(Number(l.hours)),
            description: String(l.description ?? ''),
          })),
        ),
      (e) => setError(toUiMessage(e)),
    );
  }, [editing]);

  const patch = (i: number, p: Partial<FormLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));

  async function save() {
    setError('');
    if (lines.length === 0 || lines.some((l) => !l.workDate || !l.projectId || !(Number(l.hours) > 0))) {
      setError('Every line needs a date, a project and the hours worked.');
      return;
    }
    const body = lines.map((l) => ({ workDate: l.workDate, projectId: l.projectId, hours: Number(l.hours), description: l.description.trim() || undefined }));
    setSaving(true);
    try {
      if (editing) await projectsApi.updateTimesheet(editing.id, { lines: body });
      else await projectsApi.createTimesheet({ employeeId, weekStartDate: week, lines: body });
      onSaved();
    } catch (e) {
      setError(toUiMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={editing ? 'Edit timesheet' : 'Add timesheet'}
      sub="Your hours for one week. Save it as a Draft, then press Submit to send it for approval."
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      {error ? <div className="notice error">{error}</div> : null}
      <label>
        Week starting (Monday){' '}
        <input type="date" value={week} disabled={Boolean(editing)} onChange={(e) => setWeek(e.target.value)} />
      </label>
      <table className="table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Project</th>
            <th>Hours</th>
            <th>What you did</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>
                <input type="date" value={l.workDate} onChange={(e) => patch(i, { workDate: e.target.value })} />
              </td>
              <td>
                <select value={l.projectId} onChange={(e) => patch(i, { projectId: e.target.value })}>
                  <option value="">Choose…</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.project_no} - {p.name}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <input type="number" min="0.25" max="24" step="0.25" value={l.hours} onChange={(e) => patch(i, { hours: e.target.value })} style={{ width: '5rem' }} />
              </td>
              <td>
                <input maxLength={200} value={l.description} onChange={(e) => patch(i, { description: e.target.value })} />
              </td>
              <td>
                <button type="button" className="btn sm danger" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="btn sm" onClick={() => setLines((ls) => [...ls, blankLine(week)])}>
        ＋ Add line
      </button>
      <EditExtras recordId={editing?.id} />
    </Modal>
  );
}

export function TimesheetsPage({ actions }: { actions?: ActionSet } = {}) {
  const canApprove = actions?.approve ?? true;
  const [rejecting, setRejecting] = useState<ProjectTimesheet | null>(null);
  const [timesheets, setTimesheets] = useState<ProjectTimesheet[]>([]);
  const [approvalQueue, setApprovalQueue] = useState<ProjectTimesheet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<'ALL' | 'QUEUE'>('ALL');
  const toast = useToast();
  const [formFor, setFormFor] = useState<{ editing: ProjectTimesheet | null } | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const canAdd = actions?.add ?? true;
  const canEdit = actions?.edit ?? true;
  const canSubmit = actions?.submit ?? true;
  const canDelete = actions?.delete ?? false;

  useEffect(() => {
    void getEssDashboard().then((p) => setMe(p?.id ?? null), () => setMe(null));
    void projectsApi.list().then((r) => setProjects(r.rows), () => undefined);
  }, []);

  // the top bar's "＋ Add New" opens the same form
  useLayoutEffect(() => {
    const onAdd = (e: Event) => {
      const ce = e as CustomEvent<{ pageId?: string; handled?: boolean }>;
      if (ce.detail?.pageId !== 'proj-timesheets' || ce.detail.handled || !canAdd) return;
      ce.detail.handled = true;
      openAdd();
    };
    window.addEventListener('v40-add-record', onAdd);
    return () => window.removeEventListener('v40-add-record', onAdd);
  });

  function openAdd() {
    if (!me) {
      setError('Your login is not linked to an employee record, so a timesheet cannot be made. Ask HR.');
      return;
    }
    setFormFor({ editing: null });
  }

  const sendIn = async (ts: ProjectTimesheet) => {
    try {
      setError('');
      await projectsApi.submitTimesheet(ts.id);
      toast('Timesheet sent for approval.');
      await loadData();
    } catch (err) {
      setError(toUiMessage(err));
    }
  };
  const removeIt = async (ts: ProjectTimesheet) => {
    try {
      setError('');
      await projectsApi.deleteTimesheet(ts.id);
      toast('Timesheet deleted.');
      await loadData();
    } catch (err) {
      setError(toUiMessage(err));
    }
  };

  const loadData = async () => {
    try {
      setLoading(true);
      setError('');
      const [all, queue] = await Promise.all([
        projectsApi.listTimesheets(),
        // only approvers have a queue; the server refuses everybody else
        canApprove ? projectsApi.getApprovalQueue() : Promise.resolve([] as ProjectTimesheet[]),
      ]);
      setTimesheets(all);
      setApprovalQueue(queue);
    } catch (err: any) {
      setError(err.message || 'Failed to load timesheets');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleApprove = async (id: string) => {
    try {
      setError('');
      await projectsApi.approveTimesheet(id);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to approve timesheet');
    }
  };


  return (
    <div className="page-body">
      <PageHead
        title="Project Timesheets"
        sub="Employee weekly timesheet submission, day validation (max 24h), and GL labour cost absorption on approval."
      />

      {error && <div className="notice error">{error}</div>}

      {canAdd ? (
        <div className="x-mb-1_5rem">
          <button type="button" className="btn primary" onClick={openAdd}>
            ＋ Add timesheet
          </button>
        </div>
      ) : null}
      {formFor && me ? (
        <TimesheetForm
          editing={formFor.editing}
          employeeId={me}
          projects={projects}
          onClose={() => setFormFor(null)}
          onSaved={() => {
            setFormFor(null);
            toast('Timesheet saved.');
            void loadData();
          }}
        />
      ) : null}

      <div className="x-d-flex x-gap-0_5rem x-mb-1_5rem x-bb-1px-solid-line-strong">
        <button
          className={`tab-btn ${activeTab === 'ALL' ? 'active' : ''}`}
          onClick={() => setActiveTab('ALL')}
          style={{ padding: '0.5rem 1rem', border: 'none', background: 'none', borderBottom: activeTab === 'ALL' ? '2px solid #1a73e8' : 'none', fontWeight: 600 }}
        >
          All Timesheets ({timesheets.length})
        </button>
        <button
          hidden={!canApprove}
          className={`tab-btn ${activeTab === 'QUEUE' ? 'active' : ''}`}
          onClick={() => setActiveTab('QUEUE')}
          style={{ padding: '0.5rem 1rem', border: 'none', background: 'none', borderBottom: activeTab === 'QUEUE' ? '2px solid #1a73e8' : 'none', fontWeight: 600 }}
        >
          Approval Queue ({approvalQueue.length})
        </button>
      </div>

      {rejecting ? (
        <RejectDialog
          title="Reject timesheet"
          sub={`${rejecting.employee_name ?? ''} · week ${dmy(rejecting.week_start_date)}`}
          onClose={() => setRejecting(null)}
          onConfirm={async (reason) => {
            await projectsApi.rejectTimesheet(rejecting.id, reason);
            setRejecting(null);
            await loadData();
          }}
        />
      ) : null}

      {loading ? (
        <p>Loading timesheets...</p>
      ) : activeTab === 'QUEUE' ? (
        <table className="table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Week Start</th>
              <th style={{ textAlign: 'right' }}>Total Hours</th>
              <th style={{ textAlign: 'right' }}>Billable Hours</th>
              <th>Status</th>
              <ExtraHead />
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {approvalQueue.map((ts) => (
              <tr key={ts.id}>
                <td>
                  <strong>{ts.employee_name}</strong> ({ts.emp_code})
                </td>
                <td>{dmy(ts.week_start_date)}</td>
                <td style={{ textAlign: 'right' }}>{ts.total_hours} h</td>
                <td style={{ textAlign: 'right' }}>{ts.total_billable_hours} h</td>
                <td>
                  <Pill tone="warning">{ts.status}</Pill>
                </td>
                <ExtraCells id={ts.id} />
                <td>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="btn small primary" onClick={() => handleApprove(ts.id)}>
                      Approve & Post GL
                    </button>
                    <button className="btn small danger" onClick={() => setRejecting(ts)}>
                      Reject
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {approvalQueue.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '2rem' }}>
                  No pending timesheets in approval queue.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Week Start</th>
              <th style={{ textAlign: 'right' }}>Total Hours</th>
              <th style={{ textAlign: 'right' }}>Billable Hours</th>
              <th>Status</th>
              <ExtraHead />
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {timesheets.map((ts) => (
              <tr key={ts.id}>
                <td>
                  <strong>{ts.employee_name}</strong> ({ts.emp_code})
                </td>
                <td>{dmy(ts.week_start_date)}</td>
                <td style={{ textAlign: 'right' }}>{ts.total_hours} h</td>
                <td style={{ textAlign: 'right' }}>{ts.total_billable_hours} h</td>
                <td>
                  <Pill tone={ts.status === 'APPROVED' ? 'success' : ts.status === 'SUBMITTED' ? 'warning' : 'neutral'}>
                    {ts.status}
                  </Pill>
                  {ts.status === 'REJECTED' && ts.rejection_reason ? <div className="muted">{ts.rejection_reason}</div> : null}
                </td>
                <ExtraCells id={ts.id} />
                <td>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    {(ts.status === 'DRAFT' || ts.status === 'REJECTED') && canEdit ? (
                      <button className="btn small" onClick={() => setFormFor({ editing: ts })}>
                        Edit
                      </button>
                    ) : null}
                    {(ts.status === 'DRAFT' || ts.status === 'REJECTED') && canSubmit ? (
                      <button className="btn small primary" onClick={() => void sendIn(ts)}>
                        Submit
                      </button>
                    ) : null}
                    {ts.status === 'DRAFT' && canDelete ? (
                      <button className="btn small danger" onClick={() => void removeIt(ts)}>
                        Delete
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {timesheets.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '2rem' }}>
                  No timesheets found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

