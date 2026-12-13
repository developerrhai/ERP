// SE-05: the record opened by View / Load Selected on the Sales Enquiries register: its details, Edit (while New or
// Qualified) and Move Forward to another department. Nothing moves by itself; each button is a person's decision.
import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { MoveForwardDialog } from '../../components/MoveForward';
import { DocsBoard } from '../crm/DocsBoard';
import { RFQ_DOC_KINDS, RfqForm } from '../crm/RfqForm';
import { RecordActions } from '../../components/workspace/RecordActions';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { lookupSalespeople } from '../../lib/scmApi';
import { useLoad } from '../../lib/useLoad';
import { spineApi, type Enquiry } from '../../lib/spineApi';

const EDITABLE = ['New', 'Qualified'];

const dateOnly = (v?: string | null): string => (v ? v.slice(0, 10) : '');
/** dd-mm-yyyy, as the registers show dates */
const shownDate = (v?: string | null): string => dateOnly(v).split('-').reverse().join('-');

export function EnquiryDialog({
  id,
  canEdit,
  onClose,
  onChanged,
}: {
  id: string;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [e, setE] = useState<Enquiry | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const people = useLoad(() => lookupSalespeople(), []);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    void spineApi.enquiry(id).then(
      (r) => alive && setE(r),
      (err: unknown) => alive && setError(err instanceof ApiError ? err.message : 'Could not load the RFQ.'),
    );
    return () => {
      alive = false;
    };
  }, [id, version]);

  const editable = !!e && EDITABLE.includes(e.status) && canEdit;

  return (
    <>
      <Modal
        title={e ? `RFQ ${e.number}` : 'RFQ'}
        sub={e ? `${e.status}${e.lost_reason ? ` · ${e.lost_reason}` : ''}` : undefined}
        size="lg"
        onClose={onClose}
        footer={
            <>
              {e ? <RecordActions docType="sales-enquiries" id={e.id} number={e.number} status={e.status} onChanged={onChanged} move={false} withPrint /> : null}
              {editable ? (
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  Edit
                </button>
              ) : null}
              {e && canEdit && e.status !== 'Lost' ? (
                <button type="button" className="btn primary" onClick={() => setMoving(true)}>
                  Move Forward
                </button>
              ) : null}
              <button type="button" className="btn" onClick={onClose}>
                Close
              </button>
            </>
        }
      >
        {error ? (
          <p role="alert" className="error-text">
            {error}
          </p>
        ) : null}
        {!e && !error ? <p className="muted">Loading…</p> : null}
        {e ? (
          <dl className="drawer-grid record-cards">
            {([
              ['RFQ No', e.number],
              ['RFQ date', shownDate(e.enq_date)],
              ['Status', e.status],
              ['Customer / prospect', e.customer_name ?? e.prospect_name],
              ['Contact person', e.contact],
              ['Source', e.source],
              ['Product', e.product],
              ['Application', e.application],
              ['Quantity', e.qty],
              ['Required date', shownDate(e.required_date)],
              ['Sales person', (people.data ?? []).find((o) => o.id === e.assigned_to_id)?.label],
              ['Price discussion', e.price_discussion],
              ['Next follow-up', shownDate(e.next_follow_up)],
              ['Remarks', e.remarks],
              ...(e.lost_reason ? [['Lost because', e.lost_reason]] : []),
            ] as [string, string | null | undefined][]).map(([label, value]) => (
              <div className="v8-mini" key={label}>
                <dt>{label}</dt>
                <dd>{value || '—'}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {e ? (
          <>
            <h3>Parts</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Customer name</th>
                    <th scope="col">Part No.</th>
                    <th scope="col">Part description</th>
                    <th scope="col">Quantity</th>
                  </tr>
                </thead>
                <tbody>
                  {(e.lines?.length ? e.lines : [{ partNo: null, description: e.product, qty: e.qty ?? '' }]).map((l, i) => (
                    <tr key={i}>
                      <td>{e.customer_name ?? e.prospect_name}</td>
                      <td>{l.partNo || '—'}</td>
                      <td>{l.description}</td>
                      <td>{l.qty ? Number(l.qty) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>Drawings and specifications</h3>
            <DocsBoard pageId="sales-enquiries" recordId={e.id} kinds={RFQ_DOC_KINDS} canEdit={canEdit} empty="No drawing or specification sheet uploaded yet." />
          </>
        ) : null}
      </Modal>
      {editing && e ? (
        <RfqForm
          enquiry={e}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setVersion((v) => v + 1);
            onChanged();
          }}
        />
      ) : null}
      {moving && e ? (
        <MoveForwardDialog
          docType="sales-enquiries"
          docId={e.id}
          docNo={e.number}
          onClose={() => setMoving(false)}
          onMoved={() => {
            setMoving(false);
            toast('Enquiry moved forward.');
            onChanged();
            onClose();
          }}
        />
      ) : null}
    </>
  );
}
