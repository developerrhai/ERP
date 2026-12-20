// Shop Floor: the eight fabrication stages with the jobs standing on each, read from the running plant routes.
import { api } from '../../lib/api';
import { useLoad } from '../../lib/useLoad';
import './routing.css';

const STAGES = ['Cutting', 'Rolling', 'Fit-Up', 'Welding', 'NDT', 'Machining', 'Assembly', 'Painting'];

export function FabricationStages() {
  const load = useLoad(() => api<{ process: string; jobs: number; wip: string }[]>('/routing/stages'), []);
  const rows = load.data ?? [];
  const at = (stage: string) =>
    rows.filter((r) => (stage === 'Cutting' ? r.process === 'cutting' || r.process === 'laser cutting' : r.process === stage.toLowerCase()));
  return (
    <div className="card">
      <h2>Fabrication Stages</h2>
      <div className="rt-cards">
        {STAGES.map((stage) => (
          <div key={stage} className="card rt-card">
            <span className="muted">{stage}</span>
            <div className="rt-num">{load.data ? at(stage).reduce((n, r) => n + r.jobs, 0) : '-'}</div>
            <span className="muted">{`WIP ${at(stage).reduce((n, r) => n + Number(r.wip), 0)}`}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
