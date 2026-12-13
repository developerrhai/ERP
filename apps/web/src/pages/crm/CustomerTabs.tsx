// Customer Master record: "Contact Persons" and "Customer Data / Compliance Docs" (CRM / Sales SRS 2.1).
import { useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { toUiError } from '../../lib/errors';
import { useLoad } from '../../lib/useLoad';
import { crmApi, type Contact, type ContactInput } from './crmApi';
import { DocsBoard, type DocKind } from './DocsBoard';

export const CUSTOMER_DOC_KINDS: readonly DocKind[] = [
  ['NDA', 'NDA (Non-Disclosure Agreement)'],
  ['VENDOR_REG', 'Vendor Registration'],
  ['OTHER', 'Other Customer Document'],
];

const BLANK = { department: '', name: '', mobile: '', email: '' };

export function ContactPersons({ customerId, canEdit }: { customerId: string; canEdit: boolean }) {
  const list = useLoad(() => crmApi.contacts(customerId), [customerId]);
  const [form, setForm] = useState(BLANK);
  const [editId, setEditId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Contact | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function act(fn: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await fn();
      setForm(BLANK);
      setEditId(null);
      setPicked(null);
      list.reload();
    } catch (e) {
      const ui = toUiError(e);
      setError(Object.values(ui.fields).join(' ') || ui.message);
    } finally {
      setBusy(false);
    }
  }

  const save = (): void => {
    const body: ContactInput = { department: form.department.trim(), name: form.name.trim(), mobile: form.mobile.trim(), email: form.email.trim() };
    void act(() => (editId ? crmApi.updateContact(customerId, editId, body) : crmApi.addContact(customerId, body)));
  };
  const box = (key: keyof typeof BLANK, label: string, max: number) => (
    <div className="field">
      <label htmlFor={`cp-${key}`}>{label}</label>
      <input id={`cp-${key}`} value={form[key]} maxLength={max} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </div>
  );

  return (
    <section aria-label="Contact persons">
      {error ? <ErrorMessage>{error}</ErrorMessage> : null}
      {list.error ? <ErrorMessage>{list.error}</ErrorMessage> : null}
      {canEdit ? (
        <>
          <div className="form-grid">
            {box('department', 'Department', 80)}
            {box('name', 'Contact person name *', 100)}
            {box('mobile', 'Mobile no.', 15)}
            {box('email', 'Email address', 254)}
          </div>
          <div className="recordbar">
            <button type="button" className="btn primary" disabled={busy || form.name.trim().length < 2} onClick={save}>
              {editId ? 'Save contact' : '＋ Add contact'}
            </button>
            {editId ? (
              <button type="button" className="btn" onClick={() => { setEditId(null); setForm(BLANK); }}>
                Cancel
              </button>
            ) : null}
          </div>
        </>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Department</th>
              <th scope="col">Contact person name</th>
              <th scope="col">Mobile no.</th>
              <th scope="col">Email address</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(list.data ?? []).length === 0 ? (
              <tr className="empty-row">
                <td colSpan={5}>{list.loading ? 'Loading…' : 'No contact persons yet.'}</td>
              </tr>
            ) : null}
            {(list.data ?? []).map((c) => (
              <tr key={c.id} aria-selected={picked?.id === c.id} onClick={() => setPicked(c)}>
                <td>{c.department || '—'}</td>
                <td>{picked?.id === c.id ? <strong>{c.name}</strong> : c.name}</td>
                <td>{c.mobile || '—'}</td>
                <td>{c.email || '—'}</td>
                <td>
                  <div className="actions">
                    <button type="button" className="btn sm" onClick={() => setPicked(c)}>
                      View
                    </button>
                    {canEdit ? (
                      <>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => { setEditId(c.id); setForm({ department: c.department ?? '', name: c.name, mobile: c.mobile ?? '', email: c.email ?? '' }); }}
                        >
                          Edit
                        </button>
                        <button type="button" className="btn sm danger" disabled={busy} onClick={() => void act(() => crmApi.deleteContact(customerId, c.id))}>
                          Delete
                        </button>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picked ? (
        <p role="status" className="notice">
          <strong>{picked.name}</strong> · {picked.department || 'No department'} · {picked.mobile || 'No mobile'} · {picked.email || 'No email'}
        </p>
      ) : null}
    </section>
  );
}

export function ComplianceDocs({ customerId, canEdit }: { customerId: string; canEdit: boolean }) {
  return <DocsBoard pageId="master-customers" recordId={customerId} kinds={CUSTOMER_DOC_KINDS} canEdit={canEdit} />;
}
