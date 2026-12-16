// apps/web/src/pages/service/AmcPage.tsx
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useEffect, useState } from 'react';
import { PageHead, Pill, inr, dmy } from '../finance/shared';
import type { ActionSet } from '../../types';
import { serviceApi, type AmcContract } from '../../lib/serviceApi';

export function AmcPage({ actions }: { actions?: ActionSet } = {}) {
  const [contracts, setContracts] = useState<AmcContract[]>([]);
  const [selectedAmc, setSelectedAmc] = useState<AmcContract | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadContracts = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await serviceApi.listAmc();
      setContracts(res.rows);
      if (selectedAmc) {
        const full = await serviceApi.getAmc(selectedAmc.id);
        setSelectedAmc(full);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load AMC contracts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContracts();
  }, []);

  const handleSelect = async (c: AmcContract) => {
    try {
      const full = await serviceApi.getAmc(c.id);
      setSelectedAmc(full);
    } catch (err: any) {
      setError(err.message || 'Failed to load contract details');
    }
  };

  const handleActivate = async (id: string) => {
    try {
      setError('');
      await serviceApi.activateAmc(id);
      loadContracts();
    } catch (err: any) {
      setError(err.message || 'Failed to activate contract');
    }
  };

  const handleApprove = async (id: string) => {
    try {
      setError('');
      await serviceApi.approveAmc(id);
      loadContracts();
    } catch (err: any) {
      setError(err.message || 'Failed to approve contract');
    }
  };

  const handleRecognise = async (amcId: string, period: string) => {
    try {
      setError('');
      await serviceApi.recogniseRevenue(amcId, period);
      loadContracts();
    } catch (err: any) {
      setError(err.message || 'Failed to recognise revenue');
    }
  };

  return (
    <div className="page-body">
      <PageHead
        title="Annual Maintenance Contracts (AMC)"
        sub="Contract lifecycle, automated visit schedules, billing schedules, and daily straight-line revenue recognition (Ind AS 115)."
      />

      {error && <div className="notice error">{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: selectedAmc ? '1fr 500px' : '1fr', gap: '1.5rem' }}>
        <div>
          <div className="x-d-flex x-jc-space-between x-mb-1rem">
            <div className="x-d-flex x-gap-0_5rem">
              <span className="badge">Total Contracts: {contracts.length}</span>
              <span className="badge x-bg-he6f4ea x-c-success">
                Active: {contracts.filter((c) => c.status === 'ACTIVE').length}
              </span>
            </div>
            <button className="btn primary" onClick={() => alert('New AMC Contract form')}>
              + New AMC Contract
            </button>
          </div>

          {loading ? (
            <p>Loading AMC contracts...</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Contract No</th>
                  <th>Customer</th>
                  <th>Coverage</th>
                  <th>Timeline</th>
                  <th style={{ textAlign: 'right' }}>Contract Value</th>
                  <th>Frequency</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => handleSelect(c)}
                    style={{
                      cursor: 'pointer',
                      background: selectedAmc?.id === c.id ? '#e8f0fe' : undefined,
                    }}
                  >
                    <td><strong>{c.contract_no}</strong></td>
                    <td>{c.customer_name || '—'}</td>
                    <td>{c.coverage}</td>
                    <td>{dmy(c.start_date)} to {dmy(c.end_date)}</td>
                    <td style={{ textAlign: 'right' }}>{inr(c.contract_value)}</td>
                    <td>{c.visit_frequency}</td>
                    <td>
                      <Pill tone={c.status === 'ACTIVE' ? 'success' : 'neutral'}>{c.status}</Pill>
                    </td>
                    <td>
                      {c.status === 'DRAFT' && c.approval_status !== 'APPROVED' && (actions?.approve ?? true) && (
                        <button
                          className="btn small primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApprove(c.id);
                          }}
                        >
                          Approve
                        </button>
                      )}
                      {c.status === 'DRAFT' && c.approval_status !== 'APPROVED' && !(actions?.approve ?? true) && (
                        <span className="v8-sub">Waiting for approval</span>
                      )}
                      {c.status === 'DRAFT' && c.approval_status === 'APPROVED' && (actions?.edit ?? true) && (
                        <button
                          className="btn small primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleActivate(c.id);
                          }}
                        >
                          Activate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {contracts.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: '2rem' }}>
                      No AMC contracts found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Contract Schedule & Revenue Recognition Drawer */}
        {selectedAmc && (
          <div className="x-bg-card x-bd-1px-solid-line-strong x-r-6px x-p-1_25rem">
            <div className="x-d-flex x-jc-space-between x-mb-1rem">
              <div>
                <h3 className="x-m-0">{selectedAmc.contract_no}</h3>
                <div className="x-fs-13px x-c-muted">{selectedAmc.customer_name} • {selectedAmc.coverage}</div>
              </div>
              <button className="btn small" onClick={() => setSelectedAmc(null)}>✕</button>
            </div>

            {/* Visit Schedule */}
            <div className="x-mb-1_5rem">
              <h4>Visit Schedule ({selectedAmc.visitSchedule?.length || 0} visits)</h4>
              <div className="x-maxh-160px x-ovy-auto">
                <table className="table" style={{ fontSize: '12px' }}>
                  <thead>
                    <tr>
                      <th>Due Date</th>
                      <th>Serial</th>
                      <th>Status</th>
                    <ExtraHead />
                    </tr>
                  </thead>
                  <tbody>
                    {selectedAmc.visitSchedule?.map((vs: any) => (
                      <tr key={vs.id}>
                        <td>{dmy(vs.due_date)}</td>
                        <td>{vs.serial_number || 'General Site'}</td>
                        <td><Pill tone={vs.status === 'COMPLETED' ? 'success' : 'neutral'}>{vs.status}</Pill></td>
                        <ExtraCells id={vs.id} />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Revenue Recognition Schedule */}
            <div>
              <h4>Daily Straight-Line Revenue Recognition</h4>
              <div className="x-maxh-220px x-ovy-auto">
                <table className="table" style={{ fontSize: '12px' }}>
                  <thead>
                    <tr>
                      <th>Period</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th>Status</th>
                      <ExtraHead />
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedAmc.revenueSchedule?.map((rs: any) => (
                      <tr key={rs.id}>
                        <td><strong>{rs.period}</strong></td>
                        <td style={{ textAlign: 'right' }}>{inr(rs.amount)}</td>
                        <td><Pill tone={rs.status === 'RECOGNISED' ? 'success' : 'warning'}>{rs.status}</Pill></td>
                        <ExtraCells id={rs.id} />
                        <td>
                          {rs.status === 'PENDING' && (actions?.post ?? true) && (
                            <button
                              className="btn small primary"
                              onClick={() => handleRecognise(selectedAmc.id, rs.period)}
                            >
                              Recognise
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
