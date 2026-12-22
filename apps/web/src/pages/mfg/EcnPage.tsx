// Phase 42: Engineering Change Order register. Read-only - a row is raised automatically when a released BOM
// is revised (see "New revision" on the Bill of Materials page); there is nothing to add or edit here.
import { mlist } from '../../lib/mfgApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { s } from '../qms/Shared';
import { ErrorBox, PageHead } from '../finance/shared';
import { Grid } from './Ui';
import { RecordActions } from '../../components/workspace/RecordActions';
import { useState } from 'react';
import { DN_TRACKER, DRAWING_REVISION, FormatTab } from '../engineering/EcnFormats';

const TABS = [
  ['register', 'ECN Register'],
  ['dn', 'A · DN Tracker'],
  ['rev', 'B · Drawing Revision Record'],
] as const;

export function EcnPage({ actions }: { actions: ActionSet }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('register');
  return (
    <>
      <div className="v9-subtabs" role="tablist" aria-label="ECR / ECN formats">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'v9-subtab active' : 'v9-subtab'} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'dn' ? <FormatTab fmt={DN_TRACKER} /> : tab === 'rev' ? <FormatTab fmt={DRAWING_REVISION} /> : <EcnRegister actions={actions} />}
    </>
  );
}

export function EcnRegister({ actions, title = 'Engineering Change Orders', sub = 'Every change raised when a released bill of materials was revised. Sales, Purchase and Production were alerted on each one.' }: { actions: ActionSet; title?: string; sub?: string }) {
  void actions;
  const list = useLoad(() => mlist('/ecn'), []);
  return (
    <>
      <PageHead
        title={title}
        sub={sub}
      />
      <ErrorBox message={list.error} />
      <Grid
        rows={list.data?.rows ?? []}
        loading={list.loading}
        empty="No engineering changes yet."
        rowKey={(r) => s(r.id)}
        cols={[
          { h: 'ECN/ECO', r: (r) => s(r.number) },
          { h: 'Item', r: (r) => `${s(r.itemCode)} · ${s(r.itemName)}` },
          { h: 'From BOM', r: (r) => `${s(r.fromBomNo)} (rev ${s(r.fromRevision)})` },
          { h: 'To BOM', r: (r) => `${s(r.toBomNo)} (rev ${s(r.toRevision)})` },
          { h: 'Reason', r: (r) => s(r.reason) },
          { h: 'Raised by', r: (r) => s(r.raisedByName) },
          { h: 'Date', r: (r) => s(r.createdAt).slice(0, 10) },
          { h: '', r: (r) => <RecordActions docType="mfg-ecn" id={s(r.id)} number={s(r.number)} /> },
        ]}
      />
    </>
  );
}
