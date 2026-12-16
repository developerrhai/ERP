// Customer Master (crm-customer360) and Supplier Master (scm-suppliers), docs/phases/PHASE-06.md §7.
// Type the name and the GSTIN: leaving the GSTIN field decodes it OFFLINE (state, PAN, type) with the chip
// "GSTIN format OK — not checked on portal". Possible duplicates show inline; "This is a different party"
// must be ticked to continue past a warning. A new supplier is "Pending approval" until it is submitted and
// approved; a credit-limit increase goes to approval, a decrease applies at once.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useExtraFields } from '../../components/ExtraFields';
import { hasV40Register, V40Register } from '../sales/V40Register';
import { useFrame } from '../frame/V40TabFrame';
import { V40Body } from '../procurement/V40Body';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { Pager } from '../../components/Pager';
import { useToast } from '../../components/Toast';
import { toUiError, toUiMessage } from '../../lib/errors';
import { inr } from '../../lib/approvalsApi';
import {
  addBankAccount,
  checkDuplicates,
  createCustomer,
  createSupplier,
  decodeGstin,
  getCustomer,
  listCustomers,
  listSuppliers,
  requestCreditChange,
  submitSupplier,
  updateCustomer,
  verifyBankAccount,
  type Customer,
  type DupHit,
  type GstinDecode,
  type Paged,
  type RegType,
  type Supplier, setSupplierMaterialClass, listStates } from '../../lib/mastersApi';
import { useLoad } from '../../lib/useLoad';
import { getJson } from '../../lib/scmApi';
import { ComplianceDocs, ContactPersons } from '../crm/CustomerTabs';
import type { ActionSet } from '../../types';

type Kind = 'CUSTOMER' | 'SUPPLIER';
const REG_TYPES: { value: RegType; label: string }[] = [
  { value: 'REGULAR', label: 'Regular' },
  { value: 'COMPOSITION', label: 'Composition' },
  { value: 'SEZ', label: 'SEZ' },
  { value: 'UNREGISTERED', label: 'Unregistered' },
  { value: 'OVERSEAS', label: 'Overseas' },
];

const approvalLabel: Record<string, string> = {
  PENDING: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

interface MaterialRow {
  id: string;
  code: string;
  name: string;
  value: string;
}

/** REQ-04: marks an existing supplier as Direct Material or Indirect. */
function MaterialClassDialog({ row, onClose, onSaved }: { row: MaterialRow; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(row.value === 'Direct Material' ? 'DIRECT' : row.value === 'Indirect' ? 'INDIRECT' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Material class"
      sub={`${row.code} · ${row.name}`}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setSupplierMaterialClass(row.id, (value || null) as 'DIRECT' | 'INDIRECT' | null)
                .then(onSaved)
                .catch((e: unknown) => {
                  setError(toUiMessage(e));
                  setBusy(false);
                });
            }}
          >
            Save
          </button>
        </>
      }
    >
      {error ? <p role="alert">{error}</p> : null}
      <div className="field">
        <label htmlFor="mc-value">Material class</label>
        <select id="mc-value" value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Not set</option>
          <option value="DIRECT">Direct Material</option>
          <option value="INDIRECT">Indirect</option>
        </select>
      </div>
    </Modal>
  );
}

export function PartyMasterPage({ kind, actions }: { kind: Kind; actions: ActionSet }) {
  const toast = useToast();
  const { pageId: routePage = '' } = useParams();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<
    'add' | { credit: Customer } | { bank: Supplier } | { material: MaterialRow } | { view: Customer; tab: CustomerTab } | { edit: Customer } | null
  >(null);
  const [rowError, setRowError] = useState('');
  /** View / Edit of a register row: the row of this page, else the record by id. */
  const openCustomer = (id: string, mode: 'view' | 'edit', tab: CustomerTab = 'details'): void => {
    setRowError('');
    const done = (c: Customer): void => setDialog(mode === 'view' ? { view: c, tab } : { edit: c });
    // the full record carries the addresses; the list row does not
    getCustomer(id).then(done, (e: unknown) => {
      const hit = rows.find((x) => x.id === id) as Customer | undefined;
      if (hit && mode === 'view') done(hit);
      else setRowError(toUiMessage(e));
    });
  };
  const isCustomer = kind === 'CUSTOMER';
  // Supplier Master inside the V40 tab frame: the V40 tabs and columns (procurement/V40Body.tsx)
  const inFrame = Boolean(useFrame());
  const v40Suppliers = inFrame && !isCustomer;
  // inside the V40 frame the register below has its own search box, which is the one that filters it
  const ownSearch = !(v40Suppliers || (inFrame && isCustomer && hasV40Register(routePage)));
  const load = useLoad<Paged<Customer | Supplier>>(
    () => (isCustomer ? listCustomers({ q, page }) : listSuppliers({ q, page })),
    [kind, q, page],
  );
  const rows = load.data?.rows ?? [];
  // Customer 360° and Customer Master share this screen; the heading follows the page that was opened
  const title = isCustomer ? (routePage === 'crm-customer360' ? 'Customer 360°' : 'Customer Master') : 'Supplier Master';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          <p>
            {isCustomer
              ? 'Customers with GSTIN, state, payment terms and credit limit.'
              : 'Material suppliers and contractors with GSTIN, MSME details and bank accounts.'}
          </p>
        </div>
        <div className="actions">
          {actions.add ? (
            <button type="button" className="btn primary" onClick={() => setDialog('add')}>
              ＋ Add {isCustomer ? 'Customer' : 'Supplier'}
            </button>
          ) : null}
        </div>
      </div>
      {ownSearch ? (
        <div className="recordbar">
          <input
            type="search"
            placeholder="Search by name, code or GSTIN…"
            aria-label={`Search ${title}`}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
      ) : null}
      {load.error ? <ErrorMessage onReload={load.reload}>{load.error}</ErrorMessage> : null}
      {rowError ? <ErrorMessage onReload={() => setRowError('')}>{rowError}</ErrorMessage> : null}
      {v40Suppliers ? (
        <V40Body
          pageId="scm-suppliers"
          actions={actions}
          reloadKey={load.data}
          onChanged={load.reload}
          extraActions={(r) =>
            actions.edit ? (
              <>
              <button
                type="button"
                className="btn sm"
                aria-label={`Bank accounts of ${String(r.vendorId)}`}
                onClick={() =>
                  setDialog({
                    bank: {
                      id: String(r.id),
                      code: String(r.vendorId),
                      name: String(r.vendorName),
                    } as Supplier,
                  })
                }
              >
                Bank
              </button>
              <button
                type="button"
                className="btn sm"
                aria-label={`Material class of ${String(r.vendorId)}`}
                onClick={() =>
                  setDialog({
                    material: { id: String(r.id), code: String(r.vendorId), name: String(r.vendorName), value: typeof r.materialClass === 'string' ? r.materialClass : '' },
                  })
                }
              >
                Material class
              </button>
              </>
            ) : null
          }
        />
      ) : (
      <V40Register
        pageId={isCustomer ? routePage : ''}
        actions={actions}
        sortable={isCustomer}
        reloadKey={load.data}
        onChanged={load.reload}
        onOpen={isCustomer ? (id) => openCustomer(id, 'view') : undefined}
        onEdit={isCustomer && actions.edit ? (id) => openCustomer(id, 'edit') : undefined}
        canEditRow={() => true}
        rowExtra={(r) =>
          isCustomer ? (
            <>
              <button type="button" className="btn sm" onClick={() => openCustomer(String(r.id), 'view', 'contacts')}>
                Contacts
              </button>
              <button type="button" className="btn sm" onClick={() => openCustomer(String(r.id), 'view', 'compliance')}>
                Compliance Docs
              </button>
              {actions.edit ? (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => {
                    const c = rows.find((x) => x.id === r.id);
                    if (c) setDialog({ credit: c as Customer });
                  }}
                >
                  Credit
                </button>
              ) : null}
            </>
          ) : null
        }
        fallback={
          <>
            <div className="card table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Name</th>
                    <th scope="col">GSTIN</th>
                    <th scope="col">Type</th>
                    {isCustomer ? <th scope="col">Credit limit</th> : <th scope="col">Kind</th>}
                    <th scope="col">Approval</th>
                    <ExtraHead />
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.code}</strong>
                      </td>
                      <td>{r.name}</td>
                      <td>{r.gstin ?? '—'}</td>
                      <td>{REG_TYPES.find((t) => t.value === r.gstRegistrationType)?.label}</td>
                      <td>
                        {isCustomer
                          ? (r as Customer).creditLimit === null
                            ? 'No limit'
                            : inr((r as Customer).creditLimit)
                          : (r as Supplier).supplierType === 'CONTRACTOR'
                            ? 'Contractor'
                            : 'Material'}
                      </td>
                      <td>
                        <span
                          className={`status ${r.approvalStatus === 'APPROVED' ? 'approved' : r.approvalStatus === 'REJECTED' ? 'rejected' : 'pending'}`}
                        >
                          {approvalLabel[r.approvalStatus]}
                        </span>
                      </td>
                      <ExtraCells id={r.id} />
                      <td>
                        <div className="actions">
                          {isCustomer && actions.edit ? (
                            <button
                              type="button"
                              className="btn sm"
                              aria-label={`Change credit of ${r.code}`}
                              onClick={() => setDialog({ credit: r as Customer })}
                            >
                              Credit
                            </button>
                          ) : null}
                          {!isCustomer && actions.edit ? (
                            <button
                              type="button"
                              className="btn sm"
                              aria-label={`Bank accounts of ${r.code}`}
                              onClick={() => setDialog({ bank: r as Supplier })}
                            >
                              Bank
                            </button>
                          ) : null}
                          {!isCustomer && actions.submit && r.approvalStatus !== 'APPROVED' ? (
                            <button
                              type="button"
                              className="btn sm primary"
                              aria-label={`Submit ${r.code} for approval`}
                              onClick={() => {
                                submitSupplier(r.id)
                                  .then(() => {
                                    toast(`${r.code} sent for approval.`);
                                    load.reload();
                                  })
                                  .catch((err: unknown) => toast(toUiMessage(err)));
                              }}
                            >
                              Submit for Approval
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {load.loading && !load.data ? (
                    <tr className="empty-row">
                      <td colSpan={7}>Loading…</td>
                    </tr>
                  ) : null}
                  {load.data && rows.length === 0 ? (
                    <tr className="empty-row">
                      <td colSpan={7}>
                        No {isCustomer ? 'customers' : 'suppliers'} yet. Click ＋ Add to create the
                        first one.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {load.data ? (
              <Pager
                page={load.data.meta.page}
                size={load.data.meta.size}
                total={load.data.meta.total}
                onPage={setPage}
              />
            ) : null}
          </>
        }
      />
      )}
      {dialog === 'add' ? (
        <PartyForm
          kind={kind}
          onClose={() => setDialog(null)}
          onSaved={(code) => {
            setDialog(null);
            load.reload();
            toast(`${code} saved.`);
          }}
        />
      ) : null}
      {dialog && typeof dialog === 'object' && 'credit' in dialog ? (
        <CreditDialog
          customer={dialog.credit}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            load.reload();
            toast(msg);
          }}
        />
      ) : null}
      {dialog && typeof dialog === 'object' && 'view' in dialog ? (
        <CustomerViewDialog
          customer={dialog.view}
          first={dialog.tab}
          canEdit={actions.edit}
          onClose={() => {
            setDialog(null);
            load.reload();
          }}
        />
      ) : null}
      {dialog && typeof dialog === 'object' && 'edit' in dialog ? (
        <CustomerEditDialog
          customer={dialog.edit}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            load.reload();
            toast(msg);
          }}
        />
      ) : null}
      {dialog && typeof dialog === 'object' && 'material' in dialog ? (
        <MaterialClassDialog
          row={dialog.material}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            toast('Material class saved.');
            load.reload();
          }}
        />
      ) : null}
      {dialog && typeof dialog === 'object' && 'bank' in dialog ? (
        <BankDialog
          supplier={dialog.bank}
          onClose={() => setDialog(null)}
          onChanged={(m) => toast(m)}
        />
      ) : null}
    </>
  );
}

type CustomerTab = 'details' | 'contacts' | 'compliance';
const CUSTOMER_TABS: readonly [CustomerTab, string][] = [
  ['details', 'Details'],
  ['contacts', 'Contact Persons'],
  ['compliance', 'Customer Data / Compliance Docs'],
];

/** Payment terms of the company, for the customer forms. */
function usePaymentTerms(): { id: string; code: string; name: string }[] {
  const load = useLoad(() => getJson<{ id: string; code: string; name: string }[]>('/lookups/payment-terms').catch(() => []), []);
  return Array.isArray(load.data) ? load.data : [];
}

function TermsField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const terms = usePaymentTerms();
  return (
    <div className="field">
      <label htmlFor={id}>Payment terms</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not set</option>
        {terms.map((t) => (
          <option key={t.id} value={t.id}>
            {t.code} · {t.name}
          </option>
        ))}
      </select>
    </div>
  );
}

const addressText = (c: Customer, type: 'BILLING' | 'SHIPPING'): string => {
  const a = c.addresses?.find((x) => x.type === type);
  return a ? [a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(', ') : '';
};

function CustomerViewDialog({ customer: c, first, canEdit, onClose }: { customer: Customer; first: CustomerTab; canEdit: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<CustomerTab>(first);
  const terms = usePaymentTerms();
  const row = (label: string, value: string | number | null | undefined) => (
    <div key={label}>
      <dt>{label}</dt>
      <dd>{value === null || value === undefined || value === '' ? '—' : value}</dd>
    </div>
  );
  return (
    <Modal
      title={`${c.code} · ${c.name}`}
      size="lg"
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="tabs" role="tablist">
        {CUSTOMER_TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'tab active' : 'tab'} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'contacts' ? <ContactPersons customerId={c.id} canEdit={canEdit} /> : null}
      {tab === 'compliance' ? <ComplianceDocs customerId={c.id} canEdit={canEdit} /> : null}
      {tab === 'details' ? (
        <dl className="kv">
          {row('Customer code', c.code)}
          {row('Name', c.name)}
          {row('Division', c.division)}
          {row('Approved vendor code', c.vendorCode)}
          {row('Billing address', addressText(c, 'BILLING'))}
          {row('Shipping address', addressText(c, 'SHIPPING'))}
          {row('Payment terms', terms.find((t) => t.id === c.paymentTermId)?.name)}
          {row('Legal name', c.legalName)}
          {row('GST registration', REG_TYPES.find((t) => t.value === c.gstRegistrationType)?.label)}
          {row('GSTIN', c.gstin)}
          {row('PAN', c.pan)}
          {row('State code', c.stateCode)}
          {row('Currency', c.currencyCode)}
          {row('Credit limit', c.creditLimit === null ? 'No limit' : inr(c.creditLimit))}
          {row('Credit days', c.creditDays)}
          {row('Tier', c.tier)}
          {row('Approval', approvalLabel[c.approvalStatus])}
          {row('Status', c.status)}
        </dl>
      ) : null}
    </Modal>
  );
}

type AddressForm = { line1: string; line2: string; city: string; pincode: string };
const NO_ADDRESS: AddressForm = { line1: '', line2: '', city: '', pincode: '' };
const addressOf = (c: Customer, type: 'BILLING' | 'SHIPPING'): AddressForm => {
  const a = c.addresses?.find((x) => x.type === type);
  return a ? { line1: a.line1, line2: a.line2 ?? '', city: a.city, pincode: a.pincode ?? '' } : NO_ADDRESS;
};

function AddressFields({ id, title, value, disabled, onChange }: { id: string; title: string; value: AddressForm; disabled: boolean; onChange: (next: AddressForm) => void }) {
  const box = (key: keyof AddressForm, label: string, max: number) => (
    <div className="field">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} value={value[key]} maxLength={max} disabled={disabled} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
    </div>
  );
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="form-grid">
        {box('line1', 'Address line 1', 200)}
        {box('line2', 'Address line 2', 200)}
        {box('city', 'City', 100)}
        {box('pincode', 'PIN code', 6)}
      </div>
    </fieldset>
  );
}

function CustomerEditDialog({
  customer: c,
  onClose,
  onDone,
}: {
  customer: Customer;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState(c.name);
  const [legalName, setLegalName] = useState(c.legalName ?? '');
  const [tier, setTier] = useState<Customer['tier']>(c.tier);
  const [status, setStatus] = useState<Customer['status']>(c.status);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { pageId: routePage = 'master-customers' } = useParams();
  const extra = useExtraFields(routePage, c.id, ['Name', 'Legal name', 'Tier', 'Status', 'Vendor code', 'Division', 'Payment terms', 'Billing address', 'Shipping address', 'GSTIN', 'PAN', 'Credit limit', 'Code']);
  // vendor code and addresses come with the full customer record
  const full = useLoad(() => getCustomer(c.id), [c.id]);
  const saved = full.data?.id === c.id ? full.data : null;
  const [vendorCode, setVendorCode] = useState('');
  const [division, setDivision] = useState('');
  const [termId, setTermId] = useState('');
  const [billing, setBilling] = useState<AddressForm>(NO_ADDRESS);
  const [shipping, setShipping] = useState<AddressForm>(NO_ADDRESS);
  useEffect(() => {
    if (!saved) return;
    setVendorCode(saved.vendorCode ?? '');
    setDivision(saved.division ?? '');
    setTermId(saved.paymentTermId ?? '');
    setBilling(addressOf(saved, 'BILLING'));
    setShipping(addressOf(saved, 'SHIPPING'));
  }, [saved]);
  const save = (): void => {
    setError('');
    if (name.trim().length < 2) return setError('Enter the customer name (at least 2 letters).');
    const changed = (now: AddressForm, before: AddressForm): boolean => (Object.keys(now) as (keyof AddressForm)[]).some((k) => now[k].trim() !== before[k].trim());
    for (const [label, a] of [['billing', billing], ['shipping', shipping]] as const) {
      if (a.line1.trim() && !a.city.trim()) return setError(`Enter the city of the ${label} address.`);
      if (!a.line1.trim() && (a.line2.trim() || a.city.trim() || a.pincode.trim())) return setError(`Enter the first line of the ${label} address, or empty all its boxes.`);
      if (a.pincode.trim() && !/^\d{6}$/.test(a.pincode.trim())) return setError('A PIN code has 6 digits.');
    }
    const clean = (a: AddressForm) => ({ line1: a.line1.trim(), line2: a.line2.trim() || null, city: a.city.trim(), pincode: a.pincode.trim() || null });
    setBusy(true);
    updateCustomer(c.id, c.version, {
      name: name.trim(),
      legalName: legalName.trim() || null,
      tier,
      status,
      // only what was changed here is sent, so details that did not load are never overwritten
      ...(saved && vendorCode.trim() !== (saved.vendorCode ?? '') ? { vendorCode: vendorCode.trim() || null } : {}),
      ...(saved && division.trim() !== (saved.division ?? '') ? { division: division.trim() || null } : {}),
      ...(saved && termId !== (saved.paymentTermId ?? '') ? { paymentTermId: termId || null } : {}),
      ...(saved && changed(billing, addressOf(saved, 'BILLING')) ? { billingAddress: clean(billing) } : {}),
      ...(saved && changed(shipping, addressOf(saved, 'SHIPPING')) ? { shippingAddress: clean(shipping) } : {}),
    })
      .then(async () => {
        await extra.save(c.id);
        onDone(`${c.code} saved.`);
      })
      .catch((e: unknown) => setError(toUiMessage(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Modal
      title={`Edit ${c.code}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      {error ? <p role="alert" className="field-error">{error}</p> : null}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="ce-name">Name *</label>
          <input id="ce-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ce-legal">Legal name</label>
          <input id="ce-legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ce-tier">Tier</label>
          <select id="ce-tier" value={tier} onChange={(e) => setTier(e.target.value as Customer['tier'])}>
            {(['A', 'B', 'C', 'D'] as const).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ce-status">Status</label>
          <select id="ce-status" value={status} onChange={(e) => setStatus(e.target.value as Customer['status'])}>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="ce-vendor">Approved vendor code (our code with this customer)</label>
          <input id="ce-vendor" value={vendorCode} maxLength={30} disabled={!saved} onChange={(e) => setVendorCode(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ce-division">Division</label>
          <input id="ce-division" value={division} maxLength={100} disabled={!saved} onChange={(e) => setDivision(e.target.value)} />
        </div>
        <TermsField id="ce-terms" value={termId} onChange={setTermId} />
      </div>
      <AddressFields id="ce-bill" title="Billing address (Bill To on invoices)" value={billing} disabled={!saved} onChange={setBilling} />
      <AddressFields id="ce-ship" title="Shipping address (Ship To, when different)" value={shipping} disabled={!saved} onChange={setShipping} />
      {extra.node}
      {full.error ? <p role="status" className="muted">Vendor code and addresses could not be loaded: {full.error}</p> : null}
      <p className="muted">GSTIN, PAN and the credit limit are changed through their own controlled steps (Credit button).</p>
    </Modal>
  );
}

function PartyForm({
  kind,
  onClose,
  onSaved,
}: {
  kind: Kind;
  onClose: () => void;
  onSaved: (code: string) => void;
}) {
  const isCustomer = kind === 'CUSTOMER';
  const [name, setName] = useState('');
  const [regType, setRegType] = useState<RegType>('REGULAR');
  const [gstin, setGstin] = useState('');
  const [decoded, setDecoded] = useState<GstinDecode | null>(null);
  const [city, setCity] = useState('');
  const [mobile, setMobile] = useState('');
  const [division, setDivision] = useState('');
  const [vendorCode, setVendorCode] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [termId, setTermId] = useState('');
  const [billing, setBilling] = useState<AddressForm>(NO_ADDRESS);
  const [shipping, setShipping] = useState<AddressForm>(NO_ADDRESS);
  const [udyam, setUdyam] = useState('');
  const [msmeCategory, setMsmeCategory] = useState('');
  const [supplierType, setSupplierType] = useState<'MATERIAL' | 'CONTRACTOR'>('MATERIAL');
  const [materialClass, setMaterialClass] = useState<'' | 'DIRECT' | 'INDIRECT'>('');
  const [dups, setDups] = useState<DupHit[]>([]);
  const [different, setDifferent] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const needsGstin = regType === 'REGULAR' || regType === 'COMPOSITION' || regType === 'SEZ';
  // without a GSTIN the state cannot be read from a number, so the person chooses it
  const [stateCode, setStateCode] = useState('');
  const states = useLoad(() => (needsGstin ? Promise.resolve([]) : listStates().catch(() => [])), [needsGstin]);

  const onGstinBlur = async (): Promise<void> => {
    const value = gstin.replace(/\s+/g, '').toUpperCase();
    setGstin(value);
    if (!value) {
      setDecoded(null);
      return;
    }
    try {
      setDecoded(await decodeGstin(value));
    } catch {
      setDecoded(null);
    }
    await refreshDups(value);
  };

  const refreshDups = async (g = gstin): Promise<void> => {
    try {
      setDups(
        await checkDuplicates({
          kind,
          gstin: g || null,
          name: name || null,
          city: (isCustomer ? billing.city : city) || null,
          mobile: mobile || null,
        }),
      );
    } catch {
      setDups([]);
    }
  };

  const blocked = dups.some((d) => d.level === 'BLOCK');
  const warned = dups.some((d) => d.level === 'WARN');

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError('');
    setFields({});
    if (isCustomer) {
      for (const [label, a] of [['billing', billing], ['shipping', shipping]] as const) {
        if (a.line1.trim() && !a.city.trim()) return setError(`Enter the city of the ${label} address.`);
        if (!a.line1.trim() && (a.line2.trim() || a.city.trim() || a.pincode.trim())) return setError(`Enter the first line of the ${label} address, or empty all its boxes.`);
      }
    }
    setPending(true);
    const cleanAddress = (a: AddressForm) => ({ line1: a.line1.trim(), line2: a.line2.trim() || null, city: a.city.trim(), pincode: a.pincode.trim() || null });
    const base = {
      name,
      gstRegistrationType: regType,
      gstin: needsGstin && gstin ? gstin : null,
      ...(isCustomer
        ? {
            ...(division.trim() ? { division: division.trim() } : {}),
            ...(vendorCode.trim() ? { vendorCode: vendorCode.trim() } : {}),
            ...(contactPerson.trim() ? { contactPerson: contactPerson.trim() } : {}),
            ...(email.trim() ? { email: email.trim() } : {}),
            ...(termId ? { paymentTermId: termId } : {}),
            ...(billing.line1.trim() ? { billingAddress: cleanAddress(billing) } : {}),
            ...(shipping.line1.trim() ? { shippingAddress: cleanAddress(shipping) } : {}),
          }
        : {}),
      city: (isCustomer ? billing.city.trim() : city) || null,
      mobile: mobile || null,
      stateCode: needsGstin ? (decoded && decoded.ok ? decoded.stateCode : null) : stateCode || null,
      differentParty: different,
    };
    try {
      const saved = isCustomer
        ? await createCustomer(base)
        : await createSupplier({
            ...base,
            supplierType,
            ...(materialClass ? { materialClass } : {}),
            msmeUdyamNo: udyam || null,
            msmeCategory: (msmeCategory || null) as 'MICRO' | 'SMALL' | 'MEDIUM' | null,
          });
      onSaved(saved.code);
    } catch (err) {
      const ui = toUiError(err);
      setError(ui.message);
      setFields(ui.fields);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      title={isCustomer ? 'Add Customer' : 'Add Supplier'}
      sub={
        isCustomer
          ? 'Contact persons and compliance documents can be added to the customer after saving.'
          : 'A new supplier needs approval before it can be used on purchase documents.'
      }
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="submit"
            form="party-form"
            className="btn primary"
            disabled={pending || blocked || (warned && !different)}
          >
            {pending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="party-form" onSubmit={(e) => void save(e)} noValidate>
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        <div className="form-grid">
          <div className="field">
            <label htmlFor="pf-name">Name *</label>
            <input
              id="pf-name"
              value={name}
              maxLength={150}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void refreshDups()}
            />
            {fields.name ? <span className="field-error">{fields.name}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="pf-reg">Registration type *</label>
            <select
              id="pf-reg"
              value={regType}
              onChange={(e) => setRegType(e.target.value as RegType)}
            >
              {REG_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          {!needsGstin ? (
            <div className="field">
              <label htmlFor="pf-state">State *</label>
              <select
                id="pf-state"
                value={stateCode}
                onChange={(e) => {
                  setStateCode(e.target.value);
                  setFields((f) => ({ ...f, stateCode: '' }));
                }}
                aria-invalid={fields.stateCode ? true : undefined}
              >
                <option value="">Choose…</option>
                {(Array.isArray(states.data) ? states.data : []).map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.name}
                  </option>
                ))}
              </select>
              {fields.stateCode ? <span className="field-error">{fields.stateCode}</span> : null}
            </div>
          ) : null}
          {needsGstin ? (
            <div className="field">
              <label htmlFor="pf-gstin">GSTIN *</label>
              <input
                id="pf-gstin"
                value={gstin}
                maxLength={20}
                onChange={(e) => setGstin(e.target.value)}
                onBlur={() => void onGstinBlur()}
                aria-invalid={fields.gstin ? true : undefined}
              />
              {decoded?.ok ? (
                <span className="chip" role="status">
                  {decoded.note}: {decoded.state} • PAN {decoded.pan}
                </span>
              ) : null}
              {decoded && !decoded.ok ? (
                <span className="field-error" role="alert">
                  {decoded.message}
                </span>
              ) : null}
              {fields.gstin ? <span className="field-error">{fields.gstin}</span> : null}
            </div>
          ) : null}
          {isCustomer ? (
            <>
              <div className="field">
                <label htmlFor="pf-division">Division</label>
                <input id="pf-division" value={division} maxLength={100} onChange={(e) => setDivision(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="pf-vendor">Approved vendor code</label>
                <input id="pf-vendor" value={vendorCode} maxLength={30} onChange={(e) => setVendorCode(e.target.value)} />
              </div>
              <TermsField id="pf-terms" value={termId} onChange={setTermId} />
              <div className="field">
                <label htmlFor="pf-contact">Contact person</label>
                <input id="pf-contact" value={contactPerson} maxLength={100} onChange={(e) => setContactPerson(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="pf-email">Email</label>
                <input id="pf-email" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </>
          ) : (
            <div className="field">
              <label htmlFor="pf-city">City</label>
              <input
                id="pf-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                onBlur={() => void refreshDups()}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="pf-mobile">Mobile</label>
            <input
              id="pf-mobile"
              value={mobile}
              maxLength={15}
              onChange={(e) => setMobile(e.target.value)}
              onBlur={() => void refreshDups()}
            />
          </div>
          {!isCustomer ? (
            <>
              <div className="field">
                <label htmlFor="pf-type">Supplier kind</label>
                <select
                  id="pf-type"
                  value={supplierType}
                  onChange={(e) => setSupplierType(e.target.value as 'MATERIAL' | 'CONTRACTOR')}
                >
                  <option value="MATERIAL">Material vendor</option>
                  <option value="CONTRACTOR">Contractor</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pf-class">Material class</label>
                <select id="pf-class" value={materialClass} onChange={(e) => setMaterialClass(e.target.value as '' | 'DIRECT' | 'INDIRECT')}>
                  <option value="">Not set</option>
                  <option value="DIRECT">Direct Material</option>
                  <option value="INDIRECT">Indirect</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pf-udyam">Udyam number</label>
                <input
                  id="pf-udyam"
                  value={udyam}
                  placeholder="UDYAM-MH-26-0012345"
                  onChange={(e) => setUdyam(e.target.value.toUpperCase())}
                />
                {fields.msmeUdyamNo ? (
                  <span className="field-error">{fields.msmeUdyamNo}</span>
                ) : null}
              </div>
              <div className="field">
                <label htmlFor="pf-msme">MSME category</label>
                <select
                  id="pf-msme"
                  value={msmeCategory}
                  onChange={(e) => setMsmeCategory(e.target.value)}
                >
                  <option value="">Not an MSME</option>
                  <option value="MICRO">Micro</option>
                  <option value="SMALL">Small</option>
                  <option value="MEDIUM">Medium</option>
                </select>
              </div>
            </>
          ) : null}
        </div>
        {isCustomer ? (
          <>
            <AddressFields id="pf-bill" title="Billing address" value={billing} disabled={false} onChange={setBilling} />
            <AddressFields id="pf-ship" title="Shipping address (when different)" value={shipping} disabled={false} onChange={setShipping} />
          </>
        ) : null}
        {!isCustomer && (msmeCategory === 'MICRO' || msmeCategory === 'SMALL') ? (
          <div className="notice" role="note">
            MSME Micro/Small — must be paid within the agreed days (maximum 45).
          </div>
        ) : null}
        {dups.length > 0 ? (
          <ul className="dup-list" aria-label="Possible duplicates">
            {dups.map((d, i) => (
              <li
                key={`${d.matchId}-${i}`}
                className={d.level === 'BLOCK' ? 'field-error' : 'v8-sub'}
              >
                {d.level === 'BLOCK' ? '⛔ ' : d.level === 'WARN' ? '⚠ ' : 'ℹ '}
                {d.message}
              </li>
            ))}
          </ul>
        ) : null}
        {warned ? (
          <label className="check">
            <input
              type="checkbox"
              checked={different}
              onChange={(e) => setDifferent(e.target.checked)}
            />{' '}
            This is a different party
          </label>
        ) : null}
      </form>
    </Modal>
  );
}

function CreditDialog({
  customer,
  onClose,
  onDone,
}: {
  customer: Customer;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [limit, setLimit] = useState(customer.creditLimit ?? '');
  const [days, setDays] = useState(customer.creditDays === null ? '' : String(customer.creditDays));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const save = async (): Promise<void> => {
    setPending(true);
    setError('');
    try {
      const out = await requestCreditChange(customer.id, {
        newLimit: limit === '' ? null : Number(limit),
        newDays: days === '' ? null : Number(days),
        reason,
      });
      onDone(
        out.applied
          ? 'Credit limit lowered.'
          : 'Credit change sent for approval. The limit stays the same until it is approved.',
      );
    } catch (err) {
      setError(toUiMessage(err));
    } finally {
      setPending(false);
    }
  };
  return (
    <Modal
      size="sm"
      title={`Credit of ${customer.code}`}
      sub={`Current limit: ${customer.creditLimit === null ? 'No limit' : inr(customer.creditLimit)}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={pending}
            onClick={() => void save()}
          >
            {pending ? 'Saving…' : 'Request change'}
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="field">
        <label htmlFor="cr-limit">New credit limit (₹, empty = no limit)</label>
        <input
          id="cr-limit"
          type="number"
          min={0}
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="cr-days">Credit days</label>
        <input
          id="cr-days"
          type="number"
          min={0}
          max={365}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="cr-reason">Reason *</label>
        <textarea
          id="cr-reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <span className="v8-sub">
          Raising the limit needs approval; lowering it applies at once.
        </span>
      </div>
    </Modal>
  );
}

function BankDialog({
  supplier,
  onClose,
  onChanged,
}: {
  supplier: Supplier;
  onClose: () => void;
  onChanged: (msg: string) => void;
}) {
  const [ifsc, setIfsc] = useState('');
  const [holder, setHolder] = useState(supplier.name);
  const [acct, setAcct] = useState('');
  const [acct2, setAcct2] = useState('');
  const [error, setError] = useState('');
  const [added, setAdded] = useState<{ id: string; accountNo: string; verified: boolean }[]>([]);
  const save = async (): Promise<void> => {
    setError('');
    if (acct !== acct2) {
      setError('The two account numbers do not match.');
      return;
    }
    try {
      const b = await addBankAccount(supplier.id, {
        ifsc: ifsc.toUpperCase(),
        holderName: holder,
        accountNo: acct,
        accountNoConfirm: acct2,
      });
      setAdded((a) => [...a, b]);
      setAcct('');
      setAcct2('');
      onChanged('Bank account added. Another user must verify it before it is used for payment.');
    } catch (err) {
      setError(toUiMessage(err));
    }
  };
  return (
    <Modal
      size="sm"
      title={`Bank accounts of ${supplier.code}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn primary" onClick={() => void save()}>
            Add account
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="field">
        <label htmlFor="bk-ifsc">IFSC *</label>
        <input
          id="bk-ifsc"
          value={ifsc}
          maxLength={11}
          onChange={(e) => setIfsc(e.target.value.toUpperCase())}
        />
      </div>
      <div className="field">
        <label htmlFor="bk-holder">Account holder *</label>
        <input id="bk-holder" value={holder} onChange={(e) => setHolder(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="bk-acct">Account number *</label>
        <input
          id="bk-acct"
          value={acct}
          inputMode="numeric"
          autoComplete="off"
          onChange={(e) => setAcct(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="bk-acct2">Type the account number again *</label>
        <input
          id="bk-acct2"
          value={acct2}
          inputMode="numeric"
          autoComplete="off"
          onChange={(e) => setAcct2(e.target.value)}
        />
      </div>
      {added.map((b) => (
        <div key={b.id} className="v8-sub">
          {b.accountNo} — {b.verified ? 'Verified' : 'Awaiting second-person verification'}{' '}
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              verifyBankAccount(supplier.id, b.id)
                .then(() => {
                  setAdded((a) => a.map((x) => (x.id === b.id ? { ...x, verified: true } : x)));
                  onChanged('Bank account verified.');
                })
                .catch((err: unknown) => setError(toUiMessage(err)));
            }}
          >
            Verify
          </button>
        </div>
      ))}
    </Modal>
  );
}
