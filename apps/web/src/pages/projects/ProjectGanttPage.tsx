// apps/web/src/pages/projects/ProjectGanttPage.tsx
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useEffect, useState } from 'react';
import { PageHead, Pill, dmy } from '../finance/shared';
import { projectsApi, type Project, type ProjectTask } from '../../lib/projectsApi';
import { toUiMessage } from '../../lib/errors';
import type { ActionSet } from '../../types';

const blankTask = { name: '', plannedStart: '', plannedEnd: '' };

export function ProjectGanttPage({ actions }: { actions?: ActionSet }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [ganttData, setGanttData] = useState<{
    projectDurationDays: number;
    criticalPathTaskIds: string[];
    tasks: ProjectTask[];
    dependencies: any[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [register, setRegister] = useState<(ProjectTask & { number?: string; parent_task_id?: string | null })[]>([]);
  const [task, setTask] = useState(blankTask);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    projectsApi.list().then((res) => {
      setProjects(res.rows);
      if (res.rows.length > 0 && res.rows[0]) {
        setSelectedProjectId(res.rows[0].id);
      }
    });
  }, []);

  const loadGantt = async (projectId: string) => {
    try {
      setLoading(true);
      setError('');
      const data = await projectsApi.getGantt(projectId);
      setGanttData(data);
      setRegister((await projectsApi.listTasks(projectId)) as typeof register);
    } catch (err: any) {
      setError(err.message || 'Failed to load Gantt data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedProjectId) {
      loadGantt(selectedProjectId);
    }
  }, [selectedProjectId]);

  /** Tasks are made here; Project Subtasks needs one as the parent. */
  const addTask = async () => {
    setSaving(true);
    setError('');
    try {
      const days = (Date.parse(task.plannedEnd) - Date.parse(task.plannedStart)) / 86_400_000 + 1;
      await projectsApi.createTask(selectedProjectId, {
        ...task,
        wbsCode: `${(ganttData?.tasks.length ?? 0) + 1}.0`,
        ...(days > 0 ? { durationDays: days } : {}),
      } as Partial<ProjectTask>);
      setTask(blankTask);
      await loadGantt(selectedProjectId);
    } catch (err) {
      setError(toUiMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const maxDays = Math.max(10, ganttData?.projectDurationDays ?? 10);
  const dayWidth = 40;
  const chartWidth = (maxDays + 2) * dayWidth;
  const rowHeight = 36;

  return (
    <div className="page-body">
      <PageHead
        title="Project Gantt & Critical Path"
        sub="CPM schedule calculation with Kahn's topological sort, critical path identification, and baseline tracking."
      />

      {error && <div className="notice error">{error}</div>}

      <div className="x-d-flex x-gap-1rem x-ai-center x-mb-1_5rem">
        <label>Select Project:</label>
        <select
          value={selectedProjectId}
          onChange={(e) => setSelectedProjectId(e.target.value)}
          className="input x-w-320px"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.project_no} - {p.name}
            </option>
          ))}
        </select>
        {ganttData && (
          <div className="x-d-flex x-gap-0_5rem x-ml-auto">
            <span className="badge x-bg-hfad2cf x-c-danger-hover x-fw-bold">
              Critical Path Duration: {ganttData.projectDurationDays} Days
            </span>
            <span className="badge">
              Critical Tasks: {ganttData.criticalPathTaskIds.length}
            </span>
          </div>
        )}
      </div>

      {actions?.add && selectedProjectId ? (
        <form
          className="filters"
          onSubmit={(e) => {
            e.preventDefault();
            void addTask();
          }}
        >
          <label>
            Task name{' '}
            <input required maxLength={150} value={task.name} onChange={(e) => setTask({ ...task, name: e.target.value })} />
          </label>
          <label>
            Start date{' '}
            <input required type="date" value={task.plannedStart} onChange={(e) => setTask({ ...task, plannedStart: e.target.value })} />
          </label>
          <label>
            Due date{' '}
            <input required type="date" min={task.plannedStart} value={task.plannedEnd} onChange={(e) => setTask({ ...task, plannedEnd: e.target.value })} />
          </label>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Saving…' : '＋ Add task'}
          </button>
        </form>
      ) : null}

      {loading ? (
        <p>Calculating CPM schedule...</p>
      ) : ganttData && ganttData.tasks.length > 0 ? (
        <div className="x-bd-1px-solid-line-strong x-r-6px x-ov-hidden">
          <div className="x-d-grid x-cols-320px-1fr x-bg-card2">
            <div className="x-p-0_75rem-1rem x-fw-600 x-br-1px-solid-line-strong">
              Task (WBS)
            </div>
            <div className="x-ovx-auto x-p-0_5rem-0">
              <svg width={chartWidth} height={30}>
                {Array.from({ length: maxDays + 1 }).map((_, i) => (
                  <g key={i}>
                    <line x1={i * dayWidth} y1={0} x2={i * dayWidth} y2={30} stroke="#e0e0e0" />
                    <text x={i * dayWidth + 12} y={20} fontSize="11" fill="#70757a">
                      D{i}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </div>

          <div className="x-d-grid x-cols-320px-1fr x-maxh-500px x-ovy-auto">
            {/* Task Names List */}
            <div className="x-br-1px-solid-line-strong x-bg-card">
              {ganttData.tasks.map((t) => (
                <div
                  key={t.id}
                  style={{
                    height: `${rowHeight}px`,
                    padding: '0.4rem 1rem',
                    borderBottom: '1px solid #f1f3f4',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontWeight: t.isCritical ? 600 : 400, color: t.isCritical ? '#c5221f' : '#202124' }}>
                    {t.name} ({t.duration_days}d)
                  </span>
                  {t.isCritical && <span className="x-fs-11px x-c-danger-hover x-fw-700">CRITICAL</span>}
                </div>
              ))}
            </div>

            {/* SVG Gantt Chart */}
            <div className="x-ovx-auto x-bg-card2">
              <svg width={chartWidth} height={ganttData.tasks.length * rowHeight}>
                {/* Vertical grid lines */}
                {Array.from({ length: maxDays + 1 }).map((_, i) => (
                  <line
                    key={i}
                    x1={i * dayWidth}
                    y1={0}
                    x2={i * dayWidth}
                    y2={ganttData.tasks.length * rowHeight}
                    stroke="#eee"
                  />
                ))}

                {/* Task Bars */}
                {ganttData.tasks.map((t, idx) => {
                  const es = t.earlyStart ?? 0;
                  const ef = t.earlyFinish ?? (es + Number(t.duration_days));
                  const x = es * dayWidth;
                  const width = Math.max(4, (ef - es) * dayWidth);
                  const y = idx * rowHeight + 8;
                  const isCrit = t.isCritical;

                  return (
                    <g key={t.id}>
                      {/* Bar */}
                      <rect
                        x={x}
                        y={y}
                        width={width}
                        height={20}
                        rx={3}
                        fill={isCrit ? '#d93025' : '#1a73e8'}
                      />
                      {/* Label */}
                      <text x={x + 6} y={y + 14} fontSize="10" fill="#ffffff" fontWeight="500">
                        {t.name} ({es}–{ef})
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      ) : (
        <p className="x-ta-center x-p-2rem">
          No tasks found for this project. Add tasks to see the CPM Gantt chart.
        </p>
      )}
      <h3 className="x-mt-2rem">Task register</h3>
      <table className="table">
        <thead>
          <tr>
            <th>No</th>
            <th>Task</th>
            <th>Assignee</th>
            <th>Start</th>
            <th>Due</th>
            <th style={{ textAlign: 'right' }}>Progress</th>
            <th>Status</th>
          <ExtraHead />
          </tr>
        </thead>
        <tbody>
          {register.map((t) => (
            <tr key={t.id}>
              <td>{t.number ?? t.wbs_code}</td>
              <td>
                {t.parent_task_id ? '↳ ' : ''}
                {t.name}
              </td>
              <td>{t.assignee_name ?? '—'}</td>
              <td>{t.planned_start ? dmy(t.planned_start) : '—'}</td>
              <td>{t.planned_end ? dmy(t.planned_end) : '—'}</td>
              <td style={{ textAlign: 'right' }}>{t.progress_pct}%</td>
              <td>
                <Pill tone={t.status === 'DONE' ? 'success' : t.status === 'IN_PROGRESS' || t.status === 'REVIEW' ? 'warning' : 'neutral'}>
                  {t.status}
                </Pill>
              </td>
              <ExtraCells id={t.id} />
            </tr>
          ))}
          {register.length === 0 && (
            <tr>
              <td colSpan={7} style={{ textAlign: 'center', padding: '1rem' }}>
                No tasks yet for this project.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
