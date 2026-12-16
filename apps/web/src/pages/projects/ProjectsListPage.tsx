// apps/web/src/pages/projects/ProjectsListPage.tsx
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useEffect, useState } from 'react';
import { PageHead, Pill, inr, dmy } from '../finance/shared';
import type { ActionSet } from '../../types';
import { projectsApi, type Project } from '../../lib/projectsApi';
import { DateField } from '../../ui/components';
import { todayIst } from '../../lib/ist';
import { useFrame } from '../frame/V40TabFrame';
import { ProjectTab } from './ProjectTabs';

export function ProjectsListPage({ actions }: { actions?: ActionSet } = {}) {
  const frame = useFrame();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: '',
    startDate: todayIst(),
    endDate: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
    contractValue: 500000,
    billingType: 'FIXED_MILESTONE',
  });

  const loadProjects = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await projectsApi.list();
      setProjects(res.rows);
    } catch (err: any) {
      setError(err.message || 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setError('');
      await projectsApi.create({
        name: form.name,
        start_date: form.startDate,
        end_date: form.endDate,
        contract_value: Number(form.contractValue),
        billing_type: form.billingType,
      });
      setShowModal(false);
      loadProjects();
    } catch (err: any) {
      setError(err.message || 'Failed to create project');
    }
  };

  const handleActivate = async (id: string) => {
    try {
      setError('');
      await projectsApi.activate(id);
      loadProjects();
    } catch (err: any) {
      setError(err.message || 'Failed to activate project');
    }
  };

  // every tab after the register has its own view of the projects
  if (frame && frame.index > 0) {
    return (
      <div className="page-body">
        <PageHead title="Customer Projects" sub={frame.tabName} />
        {error && <div className="notice error">{error}</div>}
        {loading ? <p>Loading projects...</p> : <ProjectTab tabName={frame.tabName} projects={projects} actions={actions} onChanged={loadProjects} />}
      </div>
    );
  }

  return (
    <div className="page-body">
      <PageHead
        title="Customer Projects"
        sub="Projects management with schedules, EVM, Gantt, timesheets, and GL profitability."
      />

      {error && <div className="notice error">{error}</div>}

      <div className="x-d-flex x-jc-space-between x-mb-1rem">
        <div className="x-d-flex x-gap-0_5rem">
          <span className="badge">Total Projects: {projects.length}</span>
          <span className="badge x-bg-he6f4ea x-c-success">
            Active: {projects.filter((p) => p.status === 'ACTIVE').length}
          </span>
        </div>
        <button className="btn primary" onClick={() => setShowModal(true)}>
          + New Project
        </button>
      </div>

      {loading ? (
        <p>Loading projects...</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Project No</th>
              <th>Project Name</th>
              <th>Customer</th>
              <th>Sales Order / Client PO</th>
              <th>Timeline</th>
              <th style={{ textAlign: 'right' }}>Contract Value</th>
              <th style={{ textAlign: 'right' }}>Approved Budget</th>
              <th style={{ textAlign: 'right' }}>Actual Cost</th>
              <th>Status</th>
              <ExtraHead />
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td>
                  <strong>{p.project_no}</strong>
                </td>
                <td>{p.name}</td>
                <td>{p.customer_name || '—'}</td>
                <td>
                  {p.so_numbers || '—'}
                  {p.client_po_nos ? <div className="muted">PO {p.client_po_nos}</div> : null}
                </td>
                <td>
                  {dmy(p.start_date)} to {dmy(p.end_date)}
                </td>
                <td style={{ textAlign: 'right' }}>{inr(p.contract_value)}</td>
                <td style={{ textAlign: 'right' }}>{inr(p.approved_budget ?? 0)}</td>
                <td style={{ textAlign: 'right' }}>{inr(p.actual_cost ?? 0)}</td>
                <td>
                  <Pill tone={p.status === 'ACTIVE' ? 'success' : p.status === 'DRAFT' ? 'neutral' : 'warning'}>
                    {p.status}
                  </Pill>
                </td>
                <ExtraCells id={p.id} />
                <td>
                  {p.status === 'DRAFT' && (actions?.edit ?? true) && (
                    <button className="btn small" onClick={() => handleActivate(p.id)}>
                      Activate
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {projects.length === 0 && (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '2rem' }}>
                  No customer projects found. Click "+ New Project" to create one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      {showModal && (
        <div className="modal-backdrop">
          <div className="modal x-maxw-500px">
            <h3>New Customer Project</h3>
            <form onSubmit={handleCreate}>
              <div className="form-group x-mb-1rem">
                <label>Project Name</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Turnkey Plant Automation"
                  className="input x-w-100pct"
                />
              </div>
              <div className="x-d-grid x-cols-1fr-1fr x-gap-1rem x-mb-1rem">
                <div className="form-group">
                  <label>Start Date</label>
                  <DateField
                    required
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="input"
                  />
                </div>
                <div className="form-group">
                  <label>End Date</label>
                  <DateField
                    required
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
              <div className="form-group x-mb-1rem">
                <label>Contract Value (₹)</label>
                <input
                  type="number"
                  required
                  value={form.contractValue}
                  onChange={(e) => setForm({ ...form, contractValue: Number(e.target.value) })}
                  className="input x-w-100pct"
                />
              </div>
              <div className="x-d-flex x-jc-flex-end x-gap-0_5rem">
                <button type="button" className="btn" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary">
                  Save Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

