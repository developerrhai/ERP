// RFQ (request for quotation) Add / Edit form: customer, contact person, the parts asked for, and their drawings and
// specification sheets (CRM / Sales SRS 2.2). Files chosen here are uploaded to the RFQ right after it is saved.
import { EditExtras } from '../../components/ExtraFields';
import { useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { toUiError } from '../../lib/errors';
import { lookupItems, type Ref } from '../../lib/inventoryApi';
import { lookupCustomers, lookupSalespeople, salesOnly, type Option } from '../../lib/scmApi';
import { ENQUIRY_SOURCES, spineApi, type Enquiry } from '../../lib/spineApi';
import { todayIso } from '../finance/shared';
import { ACCEPT, uploadDocument } from '../generic/phase4Api';
import { LookupCombo } from '../procurement/DocPage';
import { useLoad } from '../../lib/useLoad';
import { crmApi } from './crmApi';
import { QuickAddPart } from './QuickAddPart';

export const RFQ_DOC_KINDS = [
  ['DRAWING', 'Customer drawing'],
  ['SPEC', 'Specification sheet / design file'],
  ['OTHER', 'Other'],
] as const;

interface Line { itemId: string; partNo: string; description: string; qty: string }
const NEW_LINE: Line = { itemId: '', partNo: '', description: '', qty: '1' };
const day = (v?: string | null): string => (v ? v.slice(0, 10) : '');

export function RfqForm({ enquiry, onClose, onSaved }: { enquiry?: Enquiry; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const e = enquiry;
  const [customerId, setCustomerId] = useState(e?.customer_id ?? '');
  const [customerLabel, setCustomerLabel] = useState(e?.customer_name ?? '');
  const [form, setForm] = useState({
    enqDate: day(e?.enq_date) || todayIso(),
    contact: e?.contact ?? '',
    requiredDate: day(e?.required_date),
    remarks: e?.remarks ?? '',
    prospectName: e?.prospect_name ?? '',
    application: e?.application ?? '',
    source: e?.source ?? '',
    assignedToId: e?.assigned_to_id ?? '',
    priceDiscussion: e?.price_discussion ?? '',
    nextFollowUp: day(e?.next_follow_up),
    projectTemplate: e?.project_template ?? '',
  });
  const [lines, setLines] = useState<Line[]>(() => {
    if (e?.lines?.length) return e.lines.map((l) => ({ itemId: l.itemId ?? '', partNo: l.partNo ?? '', description: l.description, qty: String(Number(l.qty)) }));
    return [e ? { ...NEW_LINE, description: e.product, qty: e.qty ? String(Number(e.qty)) : '1' } : NEW_LINE];
  });
  const [drawings, setDrawings] = useState<File[]>([]);
  const [specs, setSpecs] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // the line a new part is being created for (null = the pop-up is closed)
  const [addingFor, setAddingFor] = useState<number | null>(null);
  const contacts = useLoad(() => (customerId ? crmApi.contacts(customerId).catch(() => []) : Promise.resolve([])), [customerId]);
  const people = useLoad(() => lookupSalespeople().catch(() => []), []);

  const set = (key: keyof typeof form, value: string): void => setForm((f) => ({ ...f, [key]: value }));
  const setLine = (i: number, patch: Partial<Line>): void => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save(): Promise<void> {
    setError('');
    if (!customerId && !form.prospectName.trim()) return setError('Choose the customer.');
    const filled = lines.filter((l) => l.description.trim() || l.partNo.trim() || l.itemId);
    if (filled.length === 0) return setError('Add at least one part.');
    for (const [i, l] of filled.entries()) {
      if (!l.description.trim()) return setError(`Part ${i + 1}: enter the part description.`);
      if (!(Number(l.qty) > 0)) return setError(`Part ${i + 1}: enter a quantity above 0.`);
    }
    const body = {
      ...(customerId ? { customerId } : {}),
      prospectName: customerId ? null : form.prospectName.trim(),
      contact: form.contact.trim() || null,
      requiredDate: form.requiredDate || null,
      enqDate: form.enqDate,
      remarks: form.remarks.trim() || null,
      application: form.application.trim() || null,
      source: form.source || null,
      assignedToId: form.assignedToId || null,
      priceDiscussion: form.priceDiscussion.trim() || null,
      nextFollowUp: form.nextFollowUp || null,
      projectTemplate: form.projectTemplate || null,
      lines: filled.map((l) => ({ itemId: l.itemId || null, partNo: l.partNo.trim() || null, description: l.description.trim(), qty: Number(l.qty) })),
    };
    setBusy(true);
    let id = e?.id ?? '';
    try {
      if (e) await spineApi.updateEnquiry(e.id, e.version, body);
      else id = (await spineApi.addEnquiry(body)).id;
    } catch (err) {
      const ui = toUiError(err);
      setError(Object.values(ui.fields).join(' ') || ui.message);
      setBusy(false);
      return;
    }
    // the RFQ is saved: a file that fails is reported, and can be added again from the record
    const failed: string[] = [];
    for (const [files, docType] of [[drawings, 'DRAWING'], [specs, 'SPEC']] as const) {
      for (const file of files) {
        try {
          await uploadDocument('sales-enquiries', id, file, { docType });
        } catch (err) {
          failed.push(`${file.name}: ${toUiError(err).message}`);
        }
      }
    }
    toast(failed.length ? `RFQ saved, but these files were not uploaded — ${failed.join('; ')}` : 'RFQ saved.');
    onSaved(id);
  }

  const input = (key: keyof typeof form, label: string, type = 'text') => (
    <div className="field">
      <label htmlFor={`rfq-${key}`}>{label}</label>
      <input id={`rfq-${key}`} type={type} value={form[key]} onChange={(ev) => set(key, ev.target.value)} />
    </div>
  );
  const fileBox = (id: string, label: string, files: File[], onPick: (f: File[]) => void) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="file" multiple accept={ACCEPT} onChange={(ev) => onPick(Array.from(ev.target.files ?? []))} />
      {files.length ? <small className="muted">{files.map((f) => f.name).join(', ')}</small> : null}
    </div>
  );

  return (
    <Modal
      title={e ? `Edit RFQ ${e.number}` : 'New RFQ'}
      sub="Who asked, which parts, and their drawings."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="rfq-customer">Customer *</label>
          <LookupCombo<Option>
            id="rfq-customer"
            value={customerId}
            known={customerLabel}
            search={lookupCustomers}
            label={(o) => o.label}
            onPick={(o) => {
              setCustomerId(o?.id ?? '');
              setCustomerLabel(o?.label ?? '');
              set('contact', '');
            }}
          />
        </div>
        {input('enqDate', 'RFQ date', 'date')}
        <div className="field">
          <label htmlFor="rfq-contact">Contact person</label>
          <input id="rfq-contact" list="rfq-contacts" value={form.contact} onChange={(ev) => set('contact', ev.target.value)} placeholder={customerId ? 'Choose or type' : 'Choose the customer first'} />
          <datalist id="rfq-contacts">
            {(contacts.data ?? []).map((c) => (
              <option key={c.id} value={c.name}>
                {[c.department, c.mobile, c.email].filter(Boolean).join(' · ')}
              </option>
            ))}
          </datalist>
        </div>
        {input('requiredDate', 'Delivery date', 'date')}
      </div>

      <h3>Parts</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Item master (optional)</th>
              <th scope="col">Part No.</th>
              <th scope="col">Part description *</th>
              <th scope="col">Quantity *</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  <LookupCombo<Ref>
                    id={`rfq-item-${i}`}
                    value={l.itemId}
                    search={lookupItems}
                    label={(o) => `${o.code} · ${o.name}`}
                    onPick={(o) => setLine(i, { itemId: o?.id ?? '', ...(o ? { partNo: l.partNo || o.code, description: l.description || o.name } : {}) })}
                  />
                  <button type="button" className="btn sm" onClick={() => setAddingFor(i)}>
                    ＋ Add New Part
                  </button>
                </td>
                <td>
                  <input aria-label={`Part number ${i + 1}`} value={l.partNo} maxLength={60} onChange={(ev) => setLine(i, { partNo: ev.target.value })} />
                </td>
                <td>
                  <input aria-label={`Part description ${i + 1}`} value={l.description} maxLength={200} onChange={(ev) => setLine(i, { description: ev.target.value })} />
                </td>
                <td>
                  <input aria-label={`Quantity ${i + 1}`} inputMode="decimal" value={l.qty} onChange={(ev) => setLine(i, { qty: ev.target.value })} />
                </td>
                <td>
                  {lines.length > 1 ? (
                    <button type="button" className="btn sm" aria-label={`Remove part ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" onClick={() => setLines((ls) => [...ls, NEW_LINE])}>
        ＋ Add part
      </button>

      <h3>Drawings and specifications</h3>
      <div className="form-grid">
        {fileBox('rfq-drawings', 'Customer drawings (PDF / CAD)', drawings, setDrawings)}
        {fileBox('rfq-specs', 'Specification sheet / design files', specs, setSpecs)}
        <div className="field field-wide">
          <label htmlFor="rfq-remarks">Remarks</label>
          <textarea id="rfq-remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(ev) => set('remarks', ev.target.value)} />
        </div>
      </div>

      <details>
        <summary>More details (optional)</summary>
        <div className="form-grid">
          {customerId ? null : input('prospectName', "New prospect's name (not yet a customer)")}
          {input('application', 'Application')}
          <div className="field">
            <label htmlFor="rfq-source">Source</label>
            <select id="rfq-source" value={form.source} onChange={(ev) => set('source', ev.target.value)}>
              <option value="">Not set</option>
              {ENQUIRY_SOURCES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rfq-owner">Sales person</label>
            <select id="rfq-owner" value={form.assignedToId} onChange={(ev) => set('assignedToId', ev.target.value)}>
              <option value="">Not assigned</option>
              {salesOnly(people.data ?? [], form.assignedToId).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {input('priceDiscussion', 'Price discussion')}
          {input('nextFollowUp', 'Next follow-up', 'date')}
          <div className="field">
            <label htmlFor="rfq-template">New product template</label>
            <select id="rfq-template" value={form.projectTemplate} onChange={(ev) => set('projectTemplate', ev.target.value)}>
              <option value="">None (ordinary RFQ)</option>
              <option value="BLDC">BLDC motor</option>
              <option value="SPPM">SPPM machine</option>
              <option value="CUSTOM">Custom</option>
            </select>
          </div>
        </div>
      </details>
      <EditExtras recordId={e?.id} />
      {addingFor !== null ? (
        <QuickAddPart
          initialPartNo={lines[addingFor]?.partNo ?? ''}
          onClose={() => setAddingFor(null)}
          onCreated={(p) => {
            setLine(addingFor, { itemId: p.id, partNo: p.code, description: p.name });
            setAddingFor(null);
            toast(`Part ${p.code} added to the Item Master.`);
          }}
        />
      ) : null}
    </Modal>
  );
}
