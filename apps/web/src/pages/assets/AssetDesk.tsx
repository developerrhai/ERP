// Every Assets page: the shared register of the open tab (View, Edit, Email, PDF, Word, Excel, Print, Move Forward, Docs),
// the page's Add button, the record pop-ups with their approval steps, and the tools a tab is named after.
import { useState, type ReactNode } from 'react';
import { Modal } from '../../components/Modal';
import { aget, apatch, apost, printLabels } from '../../lib/assetApi';
import type { Option, Row } from '../../lib/assetApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { dmy } from '../finance/shared';
import type { FormField } from '../mfg/Kit';
import { useFrame } from '../frame/V40TabFrame';
import type { V40Row } from '../sales/salesV40Api';
import { WmsRegister, message, recordOf, useWmsActions } from '../wms/WmsRegister';
import { AssetForm, AssetView, CategoriesTab, Labels, ScanTab, Verification } from './AssetPages';
import { useAssetChoices } from './AssetPick';
import { BlockLedger, CapForm, CapView, DisposalView, DocButtons, Rates, RunView, ShiftUsage } from './DocPages';
import { WoForm, WoView } from './MaintPages';
import { Dialog, FormModal, s, todayIso, useAccountOptions, useCostCentreOptions, useUnitOptions, useUserOptions } from './Shared';

interface Page {
  title: string;
  sub: string;
  add: string;
  editable: (status: string) => boolean;
  /** the page's documents have their own approval step, so its Approvals tab lists them */
  ownApprovals?: boolean;
}

const PAGES: Record<string, Page> = {
  'asset-master': { title: 'Asset Master', sub: 'Every asset with its cost, depreciation to date and book value. Book value is worked out, never typed.', add: '+ New asset', editable: (st) => st !== 'DISPOSED' },
  'asset-capitalization': { title: 'Capitalisation', sub: 'Turn an asset in capital work in progress into a working asset: price + freight + installation + testing + fees. GST you claim stays out of the cost.', add: '+ New capitalisation', editable: (st) => st === 'DRAFT', ownApprovals: true },
  'asset-allocation': { title: 'Asset Allocation', sub: 'Who has which asset, since when, in what condition, and when it is due back. Only a capitalised asset can be handed over.', add: '+ Hand over an asset', editable: (st) => st === 'ALLOCATED' },
  'asset-transfer': { title: 'Asset Transfer', sub: "Move an asset to another place, person, cost centre or unit. A move between units posts both units' books.", add: '+ New transfer', editable: (st) => st === 'DRAFT', ownApprovals: true },
  'asset-maintenance': { title: 'Asset Maintenance', sub: 'Maintenance jobs: checks to tick, spares drawn from the store, labour and vendor charges.', add: '+ New work order', editable: (st) => st === 'PLANNED', ownApprovals: true },
  'asset-depreciation': { title: 'Depreciation', sub: "Book depreciation (Companies Act, Schedule II) posts to the ledger. Income-tax depreciation is a memo on the block's written-down value.", add: '+ New run', editable: () => false },
  'asset-disposal': { title: 'Asset Disposal', sub: 'Sell, scrap, write off or donate an asset. The gain or loss is worked out from its book value.', add: '+ New disposal', editable: (st) => st === 'DRAFT', ownApprovals: true },
  'asset-qr': { title: 'QR and Verification', sub: 'Print labels for assets, scan them with a phone, and count the register against the floor.', add: 'Print labels', editable: () => false },
};

export const ASSET_DESK_PAGES: ReadonlySet<string> = new Set(Object.keys(PAGES));

/** Where a record being edited is read from. */
const DOC_BASE: Record<string, string> = {
  'asset-master': '/assets/by-id',
  'asset-capitalization': '/assets/capitalisations',
  'asset-allocation': '/assets/allocations',
  'asset-transfer': '/assets/transfers',
  'asset-maintenance': '/assets/maintenance',
  'asset-disposal': '/assets/disposals',
};

const day = (v: unknown): string => (v ? s(v).slice(0, 10) : '');
const text = (r: Row | undefined, keys: string[]): Record<string, string> =>
  Object.fromEntries(keys.filter((k) => r?.[k] !== null && r?.[k] !== undefined && r?.[k] !== '').map((k) => [k, s(r![k])]));

/** The asset box of a form: only assets the step accepts, with the reason when there is none. */
function assetField(use: { options: Option[]; hint: string }, existing: Row | undefined): FormField {
  const keep = existing ? { id: s(existing.assetId), label: `${s(existing.assetNo)} · ${s(existing.assetName)}` } : null;
  const options = keep && !use.options.some((o) => o.id === keep.id) ? [keep, ...use.options] : use.options;
  return { key: 'assetId', label: 'Asset', type: 'select', required: true, options, ...(use.hint && !options.length ? { hint: use.hint } : {}) };
}

interface FormProps {
  existing?: Row | undefined;
  onClose: () => void;
  onSaved: () => void;
}

function AllocationForm({ existing, onClose, onSaved }: FormProps) {
  const assets = useAssetChoices('allocate');
  const users = useUserOptions();
  return (
    <FormModal
      title={existing ? `Edit ${s(existing.allocNo)}` : 'Hand over an asset'} recordId={existing ? String(existing.id) : undefined}
      {...(existing ? { sub: `${s(existing.assetNo)} · ${s(existing.assetName)}` } : {})}
      fields={[
        ...(existing ? [] : [assetField(assets, undefined)]),
        { key: 'employeeId', label: 'Person', type: 'select', options: users.data ?? [], hint: 'Give a person, a department or a location.' },
        { key: 'department', label: 'Department' },
        { key: 'location', label: 'Location' },
        { key: 'allocatedOn', label: 'From', type: 'date' },
        { key: 'returnDue', label: 'Due back (loans)', type: 'date' },
        { key: 'conditionOut', label: 'Condition now' },
        { key: 'handoverDoc', label: 'Hand-over note or document' },
      ]}
      initial={
        existing
          ? { ...text(existing, ['employeeId', 'department', 'location', 'conditionOut', 'handoverDoc']), allocatedOn: day(existing.allocatedOn), returnDue: day(existing.returnDue) }
          : { allocatedOn: todayIso() }
      }
      onClose={onClose}
      onSubmit={async (v) => {
        if (existing) await apatch(`/assets/allocations/${s(existing.id)}`, Number(existing.version), v);
        else await apost('/assets/allocations', v);
        onSaved();
      }}
    />
  );
}

function ReturnForm({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  return (
    <FormModal
      title="Take the asset back"
      fields={[
        { key: 'returnedOn', label: 'Returned on', type: 'date' },
        { key: 'conditionIn', label: 'Condition now' },
      ]}
      initial={{ returnedOn: todayIso() }}
      onClose={onClose}
      onSubmit={async (v) => {
        await apost(`/assets/allocations/${id}/return`, v);
        onSaved();
      }}
    />
  );
}

function TransferForm({ existing, onClose, onSaved }: FormProps) {
  const assets = useAssetChoices('transfer');
  const units = useUnitOptions();
  const users = useUserOptions();
  const ccs = useCostCentreOptions();
  return (
    <FormModal
      title={existing ? `Edit ${s(existing.trNo)}` : 'New transfer'} recordId={existing ? String(existing.id) : undefined}
      fields={[
        assetField(assets, existing),
        { key: 'toUnitId', label: 'To unit (leave if it stays)', type: 'select', options: units.data ?? [] },
        { key: 'toLocation', label: 'To location' },
        { key: 'toEmployeeId', label: 'To person', type: 'select', options: users.data ?? [] },
        { key: 'toCostCentreId', label: 'To cost centre', type: 'select', options: ccs.data ?? [] },
        { key: 'condition', label: 'Condition' },
      ]}
      initial={text(existing, ['assetId', 'toUnitId', 'toLocation', 'toEmployeeId', 'toCostCentreId', 'condition'])}
      onClose={onClose}
      onSubmit={async (v) => {
        if (existing) await apatch(`/assets/transfers/${s(existing.id)}`, Number(existing.version), v);
        else await apost('/assets/transfers', v);
        onSaved();
      }}
    />
  );
}

function TransferView({ id, actions, onClose, onChanged }: { id: string; actions: ActionSet; onClose: () => void; onChanged: () => void }) {
  const doc = useLoad(() => aget(`/assets/transfers/${id}`), [id]);
  const units = useUnitOptions();
  const users = useUserOptions();
  const d = doc.data;
  const named = (list: Option[] | null | undefined, v: unknown): string => (list ?? []).find((o) => o.id === s(v))?.label ?? '—';
  return (
    <Dialog
      title={d ? `${s(d.trNo)} · ${s(d.assetName)}` : 'Transfer'}
      sub={d ? `${s(d.status)} · approval ${s(d.approvalStatus).toLowerCase()}` : ''}
      onClose={onClose}
      error={doc.error}
      footer={
        d ? (
          <DocButtons
            base="/assets/transfers"
            d={d}
            actions={actions}
            after={() => {
              doc.reload();
              onChanged();
            }}
            postLabel="Complete the move"
            postPath="complete"
            doneStatus="COMPLETED"
            cancelQuestion="Why is it cancelled?"
          />
        ) : null
      }
    >
      {d ? (
        <p>
          Asset <b>{s(d.assetNo)}</b> · requested {d.requestDate ? dmy(day(d.requestDate)) : '—'}
          <br />
          To unit <b>{named(units.data, d.toUnitId)}</b> · location <b>{s(d.toLocation) || '—'}</b> · person{' '}
          <b>{named(users.data, d.toEmployeeId)}</b> · condition {s(d.condition) || '—'}
        </p>
      ) : (
        <p>Loading…</p>
      )}
    </Dialog>
  );
}

function DisposalForm({ existing, onClose, onSaved }: FormProps) {
  const assets = useAssetChoices('dispose');
  const accounts = useAccountOptions();
  return (
    <FormModal
      title={existing ? `Edit ${s(existing.dispNo)}` : 'New disposal'} recordId={existing ? String(existing.id) : undefined}
      fields={[
        assetField(assets, existing),
        {
          key: 'method',
          label: 'How',
          type: 'select',
          required: true,
          options: [
            { id: 'SALE', label: 'Sale' },
            { id: 'SCRAP', label: 'Scrap' },
            { id: 'WRITE_OFF', label: 'Write off' },
            { id: 'DONATION', label: 'Donation' },
          ],
        },
        { key: 'disposalDate', label: 'Date', type: 'date' },
        { key: 'buyer', label: 'Buyer' },
        { key: 'saleValue', label: 'Sale value (without GST)', type: 'number' },
        { key: 'gstOnSale', label: 'GST charged on the sale', type: 'number' },
        { key: 'gstIntraState', label: 'Buyer is in the same state (CGST + SGST)', type: 'check' },
        { key: 'proceedsAccount', label: 'Money goes to', type: 'select', options: accounts.data ?? [], hint: 'Needed when there is a sale value.' },
        { key: 'itcTaken', label: 'GST credit taken when bought', type: 'number' },
        { key: 'quartersUsed', label: 'Quarters the asset was used', type: 'number' },
      ]}
      initial={
        existing
          ? {
              ...text(existing, ['assetId', 'method', 'buyer', 'saleValue', 'gstOnSale', 'proceedsAccount', 'itcTaken', 'quartersUsed']),
              disposalDate: day(existing.disposalDate),
              gstIntraState: existing.gstIntraState === false ? 'false' : 'true',
            }
          : { method: 'SALE', disposalDate: todayIso(), gstIntraState: 'true' }
      }
      onClose={onClose}
      onSubmit={async (v) => {
        const body = {
          ...v,
          gstIntraState: v.gstIntraState === 'true',
          ...(v.quartersUsed ? { quartersUsed: Number(v.quartersUsed) } : {}),
        };
        if (existing) await apatch(`/assets/disposals/${s(existing.id)}`, Number(existing.version), body);
        else await apost('/assets/disposals', body);
        onSaved();
      }}
    />
  );
}

function RunForm({ onClose, onSaved }: { onClose: () => void; onSaved: (id: string) => void }) {
  return (
    <FormModal
      title="New depreciation run"
      sub="Book: one month, after it has ended. Income tax: the financial year chosen at the top."
      fields={[
        {
          key: 'area',
          label: 'Area',
          type: 'select',
          required: true,
          options: [
            { id: 'BOOK', label: 'Book (posts to the ledger)' },
            { id: 'TAX', label: 'Income tax (memo)' },
          ],
        },
        { key: 'period', label: 'Month (book only)', type: 'month' },
      ]}
      initial={{ area: 'BOOK' }}
      onClose={onClose}
      onSubmit={async (v) => onSaved(s((await apost('/assets/depreciation/runs', v)).id))}
    />
  );
}

type Tool = 'categories' | 'blocks' | 'shift' | 'rates';
const TOOLS: Record<string, [Tool, string][]> = {
  'asset-master': [['categories', 'Categories and lives']],
  'asset-depreciation': [
    ['blocks', 'Income-tax blocks'],
    ['shift', 'Extra shifts'],
    ['rates', 'Income-tax rates'],
  ],
};

export function AssetDesk({ pageId, actions }: { pageId: string; actions: ActionSet }) {
  const page = PAGES[pageId]!;
  const w = useWmsActions();
  const tab = useFrame()?.tabName ?? '';
  const [view, setView] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);

  const close = (): void => {
    setAdding(false);
    setEditing(null);
  };
  const saved = (): void => {
    close();
    setBack(null);
    w.setError('');
    w.reload();
  };

  /** Reads the record first: the register row does not carry the approval state or the lines. */
  const edit = (id: string): void => {
    w.setError('');
    aget(`${DOC_BASE[pageId]!}/${id}`)
      .then((d) => {
        const approval = s(d.approvalStatus);
        const open = pageId === 'asset-maintenance' ? ['NOT_REQUIRED', 'REJECTED'] : ['', 'DRAFT', 'REJECTED'];
        if (pageId !== 'asset-master' && !open.includes(approval))
          w.setError(`This record is ${approval === 'PENDING' ? 'waiting for approval' : 'already approved'}, so it cannot be changed. Reject or cancel it first.`);
        else setEditing(d);
      })
      .catch((e: unknown) => w.setError(message(e)));
  };

  const form = (existing: Row | undefined): ReactNode => {
    const props = { existing, onClose: close, onSaved: saved };
    if (pageId === 'asset-master') return <AssetForm asset={existing ?? null} base="/assets/register" finance onClose={close} onSaved={saved} />;
    if (pageId === 'asset-capitalization') return <CapForm {...props} />;
    if (pageId === 'asset-allocation') return <AllocationForm {...props} />;
    if (pageId === 'asset-transfer') return <TransferForm {...props} />;
    if (pageId === 'asset-maintenance') return <WoForm base="/assets/maintenance" {...props} />;
    if (pageId === 'asset-disposal') return <DisposalForm {...props} />;
    if (pageId === 'asset-depreciation')
      return (
        <RunForm
          onClose={close}
          onSaved={(id) => {
            saved();
            setView(id);
          }}
        />
      );
    return (
      <Modal title="Print asset labels" size="lg" onClose={saved} footer={<button type="button" className="btn" onClick={saved}>Close</button>}>
        <Labels actions={actions} />
      </Modal>
    );
  };

  const record = (id: string): ReactNode => {
    const props = { id, actions, onClose: () => setView(null), onChanged: w.reload };
    if (pageId === 'asset-master')
      return (
        <AssetView
          {...props}
          base="/assets/register"
          finance
          onEdit={(r) => {
            setView(null);
            setEditing(r);
          }}
        />
      );
    if (pageId === 'asset-capitalization') return <CapView {...props} />;
    if (pageId === 'asset-transfer') return <TransferView {...props} />;
    if (pageId === 'asset-maintenance') return <WoView {...props} base="/assets/maintenance" page={pageId} />;
    if (pageId === 'asset-depreciation') return <RunView {...props} />;
    if (pageId === 'asset-disposal') return <DisposalView {...props} />;
    return null;
  };
  // a hand-over and a printed label have no steps of their own: the register's View pop-up shows them
  const hasView = pageId !== 'asset-allocation' && pageId !== 'asset-qr';

  const rowExtra = (r: V40Row): ReactNode => {
    if (pageId === 'asset-allocation' && r.status === 'ALLOCATED' && actions.edit)
      return (
        <button type="button" className="btn sm" onClick={() => setBack(recordOf(r))}>
          Take back
        </button>
      );
    if (pageId === 'asset-master' && actions.print)
      return (
        <button type="button" className="btn sm" onClick={() => void w.run(() => printLabels([recordOf(r)]), 'Label opened')}>
          QR label
        </button>
      );
    return null;
  };

  // the screen a tab is named after, above that tab's list
  let above: ReactNode = null;
  if (pageId === 'asset-qr') {
    if (/^label generation$/i.test(tab)) above = <Labels actions={actions} />;
    else if (/^(scan history|invalid scans)$/i.test(tab)) above = <ScanTab />;
    else if (/^asset verification$/i.test(tab)) above = <Verification actions={actions} />;
  } else if (TOOLS[pageId]) {
    above = (
      <div className="toolbar">
        {TOOLS[pageId]!.map(([id, label]) => (
          <button key={id} type="button" className="btn" onClick={() => setTool(id)}>
            {label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <WmsRegister
      pageId={pageId}
      title={page.title}
      sub={page.sub}
      actions={actions}
      add={[{ label: page.add, onClick: () => setAdding(true) }]}
      error={w.error}
      reloadKey={w.reloadKey}
      reload={w.reload}
      above={above}
      ownApprovals={page.ownApprovals ?? false}
      {...(hasView ? { onOpen: setView } : {})}
      {...(actions.edit ? { onEdit: edit, canEditRow: page.editable } : {})}
      rowExtra={rowExtra}
    >
      {adding ? form(undefined) : null}
      {editing ? form(editing) : null}
      {view ? record(view) : null}
      {back ? <ReturnForm id={back} onClose={() => setBack(null)} onSaved={saved} /> : null}
      {tool ? (
        <Modal title={(TOOLS[pageId] ?? []).find(([id]) => id === tool)?.[1] ?? ''} size="lg" onClose={() => setTool(null)} footer={<button type="button" className="btn" onClick={() => setTool(null)}>Close</button>}>
          {tool === 'categories' ? <CategoriesTab actions={actions} /> : null}
          {tool === 'blocks' ? <BlockLedger /> : null}
          {tool === 'shift' ? <ShiftUsage actions={actions} /> : null}
          {tool === 'rates' ? <Rates actions={actions} /> : null}
        </Modal>
      ) : null}
    </WmsRegister>
  );
}
