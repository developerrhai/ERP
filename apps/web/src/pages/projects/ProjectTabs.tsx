// The tabs of Customer Projects after the register: each shows its own view of the same projects, from the project records
// themselves (milestones, team, budget, cost, dates). Nothing is typed here.
import { useState, type ReactNode } from 'react';
import { DocumentsTabBar } from '../../components/workspace/RecordDialogs';
import { projectsApi, type Project } from '../../lib/projectsApi';
import { todayIst } from '../../lib/ist';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { Pill, dmy, inr } from '../finance/shared';
import { TabInsights, insightKind } from '../frame/TabInsights';

type Cell = ReactNode;

function Table({ head, rows, empty }: { head: string[]; rows: Cell[][]; empty: string }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, i) => (
            <tr key={i}>
              {cells.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={head.length}>{empty}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

const day = (v: unknown): string => (typeof v === 'string' && v ? dmy(v.slice(0, 10)) : '—');
const money = (v: unknown): number => Number(v ?? 0);
const used = (p: Project): string =>
  money(p.approved_budget) > 0 ? `${Math.round((money(p.actual_cost) / money(p.approved_budget)) * 100)}%` : '—';

/** What can be warned about from the project's own figures. */
function warnings(p: Project): string[] {
  const out: string[] = [];
  const open = p.status !== 'COMPLETED' && p.status !== 'CLOSED';
  if (open && p.end_date && p.end_date.slice(0, 10) < todayIst()) out.push(`Past its end date (${day(p.end_date)})`);
  if (open && money(p.approved_budget) <= 0) out.push('No approved budget');
  if (money(p.approved_budget) > 0 && money(p.actual_cost) > money(p.approved_budget)) out.push('Cost is over the approved budget');
  if (p.status === 'ON_HOLD') out.push('On hold');
  return out;
}

/** One project at a time: its milestones, team or cost heads. */
function OneProject({ projects, children }: { projects: Project[]; children: (id: string) => ReactNode }) {
  const [chosen, setChosen] = useState('');
  const id = projects.some((p) => p.id === chosen) ? chosen : (projects[0]?.id ?? '');
  if (!id) return <p className="v8-sub">There is no project yet.</p>;
  return (
    <>
      <div className="toolbar">
        <label>
          Project{' '}
          <select aria-label="Project" value={id} onChange={(e) => setChosen(e.target.value)}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_no} · {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {children(id)}
    </>
  );
}

function Milestones({ id }: { id: string }) {
  const p = useLoad(() => projectsApi.get(id), [id]);
  if (p.error) return <p role="alert">{p.error}</p>;
  return (
    <Table
      head={['Milestone', 'Due', 'Achieved', 'Acceptance criteria', 'Status']}
      empty="This project has no milestones yet. Add them on Projects → Milestones."
      rows={(p.data?.milestones ?? []).map((m: Record<string, unknown>) => [
        String(m.name ?? ''),
        day(m.target_date),
        day(m.actual_date),
        String(m.acceptance_criteria ?? '—'),
        <Pill key="s">{String(m.status ?? '')}</Pill>,
      ])}
    />
  );
}

function Team({ id }: { id: string }) {
  const p = useLoad(() => projectsApi.get(id), [id]);
  if (p.error) return <p role="alert">{p.error}</p>;
  return (
    <Table
      head={['Employee', 'Role', 'Allocation', 'From', 'To']}
      empty="Nobody is on this project yet. Add people on Projects → Project Team."
      rows={(p.data?.team ?? []).map((m: Record<string, unknown>) => [
        `${String(m.emp_code ?? '')} · ${String(m.employee_name ?? '')}`,
        String(m.role ?? ''),
        `${Number(m.allocation_pct ?? 0)}%`,
        day(m.start_date),
        day(m.end_date),
      ])}
    />
  );
}

function CostHeads({ id }: { id: string }) {
  const rows = useLoad(() => projectsApi.getBudgetVsActual(id), [id]);
  if (rows.error) return <p role="alert">{rows.error}</p>;
  return (
    <Table
      head={['Cost head', 'Budget', 'Actual', 'Left']}
      empty="No budget or cost yet."
      rows={(rows.data ?? [])
        .filter((r) => money(r.budgeted) || money(r.actual))
        .map((r) => [String(r.costHead), inr(money(r.budgeted)), inr(money(r.actual)), inr(money(r.variance))])}
    />
  );
}

export function ProjectTab({
  tabName,
  projects,
  actions,
  onChanged,
}: {
  tabName: string;
  projects: Project[];
  actions?: ActionSet | undefined;
  onChanged: () => void;
}) {
  const insight = insightKind(tabName);
  if (insight) {
    return (
      <TabInsights
        kind={insight}
        title="Projects"
        fileName="projects"
        columns={[
          { key: 'name', label: 'Project Name', type: 'text' },
          { key: 'customer', label: 'Customer', type: 'text' },
          { key: 'end', label: 'End Date', type: 'date' },
          { key: 'value', label: 'Contract Value', type: 'inr' },
          { key: 'budget', label: 'Approved Budget', type: 'inr' },
          { key: 'actual', label: 'Actual Cost', type: 'inr' },
        ]}
        rows={projects.map((p) => ({
          id: p.id,
          number: p.project_no,
          status: p.status,
          name: p.name,
          customer: p.customer_name ?? null,
          end: p.end_date?.slice(0, 10) ?? null,
          value: String(money(p.contract_value)),
          budget: String(money(p.approved_budget)),
          actual: String(money(p.actual_cost)),
        }))}
        total={projects.length}
        loading={false}
      />
    );
  }
  if (/^documents$/i.test(tabName)) {
    return (
      <DocumentsTabBar
        records={projects.map((p) => ({ key: p.id, docType: 'proj-projects', docId: p.id, docNo: p.project_no, status: p.status }))}
        canEdit={actions?.edit ?? false}
        onChanged={onChanged}
      />
    );
  }
  if (/milestone/i.test(tabName)) return <OneProject projects={projects}>{(id) => <Milestones id={id} />}</OneProject>;
  if (/team/i.test(tabName)) return <OneProject projects={projects}>{(id) => <Team id={id} />}</OneProject>;
  if (/budget/i.test(tabName)) {
    return (
      <>
        <Table
          head={['Project', 'Contract Value', 'Approved Budget', 'Actual Cost', 'Budget used']}
          empty="There is no project yet."
          rows={projects.map((p) => [
            `${p.project_no} · ${p.name}`,
            inr(money(p.contract_value)),
            inr(money(p.approved_budget)),
            inr(money(p.actual_cost)),
            used(p),
          ])}
        />
        <h4>By cost head</h4>
        <OneProject projects={projects}>{(id) => <CostHeads id={id} />}</OneProject>
      </>
    );
  }
  if (/risk/i.test(tabName)) {
    return (
      <Table
        head={['Project', 'Status', 'Warning']}
        empty="No warnings: every project is within its dates and budget."
        rows={projects.flatMap((p) => warnings(p).map((w) => [`${p.project_no} · ${p.name}`, p.status, w]))}
      />
    );
  }
  return (
    <Table
      head={['Project', 'Status', 'End date', 'Budget used', 'Health']}
      empty="There is no project yet."
      rows={projects.map((p) => {
        const w = warnings(p);
        return [
          `${p.project_no} · ${p.name}`,
          p.status,
          day(p.end_date),
          used(p),
          <Pill key="h" tone={w.length ? 'warning' : 'success'}>
            {w.length ? w.join(', ') : 'On track'}
          </Pill>,
        ];
      })}
    />
  );
}
