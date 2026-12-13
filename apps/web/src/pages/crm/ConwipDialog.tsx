// The digital CONWIP card of a project, format SAI/CONWIP/01 (CRM / Sales SRS 2.5): filled on screen, printed (or saved
// as PDF from the print window) in the layout of the company's paper card, and travelling with the drawings.
import { useEffect, useState } from 'react';
import { ErrorMessage } from '../../components/ErrorMessage';
import { Modal } from '../../components/Modal';
import { MoveForwardDialog } from '../../components/MoveForward';
import { useToast } from '../../components/Toast';
import { toUiError } from '../../lib/errors';
import { crmApi, type CardData, type ConwipCard } from './crmApi';
import { DocsBoard } from './DocsBoard';
import { RFQ_DOC_KINDS } from './RfqForm';
import { printCard } from './printCard';

const FIELDS: [key: string, label: string, type?: 'date' | 'datetime-local' | 'area'][] = [
  ['date', 'Card date', 'date'],
  ['projectName', 'Project name'],
  ['drawingNo', 'Drawing number & rev'],
  ['partDescription', 'Part description'],
  ['scheduledDelivery', 'Scheduled delivery date', 'date'],
  ['leadTime', 'Required lead time'],
  ['startAt', 'Start date & time', 'datetime-local'],
  ['endAt', 'End date & time', 'datetime-local'],
  ['preFab', 'Pre-fabrication status / notes', 'area'],
  ['fab', 'Fabrication status / notes', 'area'],
  ['teamLeader', 'Team leader'],
  ['teamMembers', 'Projected team members'],
  ['manDays', 'Total required time (man-days)'],
  ['postFab', 'Post-fabrication status / notes', 'area'],
  ['qcRemark', 'Quality inspector remark', 'area'],
];

export function ConwipDialog({ projectId, canEdit, onClose }: { projectId: string; canEdit: boolean; onClose: () => void }) {
  const toast = useToast();
  const [card, setCard] = useState<ConwipCard | null>(null);
  const [data, setData] = useState<CardData>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    let live = true;
    void crmApi.card(projectId).then(
      (c) => {
        if (!live) return;
        setCard(c);
        setData(c.data);
      },
      (e: unknown) => live && setError(toUiError(e).message),
    );
    return () => {
      live = false;
    };
  }, [projectId]);

  async function save(): Promise<boolean> {
    setBusy(true);
    setError('');
    try {
      setCard(await crmApi.saveCard(projectId, data));
      toast('CONWIP card saved.');
      return true;
    } catch (e) {
      setError(toUiError(e).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal
        title={card ? `CONWIP card · ${card.project.code}` : 'CONWIP card'}
        sub="Format No: SAI/CONWIP/01 · Rev: 00"
        size="lg"
        onClose={onClose}
        footer={
          <>
            {canEdit ? (
              <button type="button" className="btn primary" disabled={busy || !card} onClick={() => void save()}>
                {busy ? 'Saving…' : 'Save card'}
              </button>
            ) : null}
            <button type="button" className="btn" disabled={!card} onClick={() => card && printCard(card.project, data)}>
              Print / PDF
            </button>
            {canEdit ? (
              // the card is saved first so the next department sees what is on the screen
              <button type="button" className="btn" disabled={busy || !card} onClick={() => void save().then((ok) => ok && setMoving(true))}>
                Move Forward
              </button>
            ) : null}
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
          </>
        }
      >
        {error ? <ErrorMessage>{error}</ErrorMessage> : null}
        {!card && !error ? <p className="muted">Loading…</p> : null}
        {card ? (
          <>
            <p className="notice">
              <strong>Project ID:</strong> {card.project.code} · <strong>Customer:</strong> {card.project.customer ?? '—'} ·{' '}
              <strong>Customer PO:</strong> {card.project.customerPoNo ?? '—'} · <strong>SO:</strong> {card.project.orderNo ?? '—'}
            </p>
            <div className="form-grid">
              {FIELDS.map(([key, label, type]) => (
                <div className={type === 'area' ? 'field field-wide' : 'field'} key={key}>
                  <label htmlFor={`cw-${key}`}>{label}</label>
                  {type === 'area' ? (
                    <textarea id={`cw-${key}`} rows={2} maxLength={2000} disabled={!canEdit} value={data[key] ?? ''} onChange={(e) => setData({ ...data, [key]: e.target.value })} />
                  ) : (
                    <input id={`cw-${key}`} type={type ?? 'text'} disabled={!canEdit} value={data[key] ?? ''} onChange={(e) => setData({ ...data, [key]: e.target.value })} />
                  )}
                </div>
              ))}
            </div>
            <h3>Drawings from the RFQ</h3>
            {card.enquiry ? (
              <DocsBoard pageId="sales-enquiries" recordId={card.enquiry.id} kinds={RFQ_DOC_KINDS} canEdit={false} empty="No drawing on the RFQ." />
            ) : (
              <p className="muted">This project did not come from an RFQ.</p>
            )}
          </>
        ) : null}
      </Modal>
      {moving && card ? (
        <MoveForwardDialog
          docType="proj-projects"
          docId={card.project.id}
          docNo={card.project.code}
          onClose={() => setMoving(false)}
          onMoved={() => {
            setMoving(false);
            toast('Project moved forward.');
          }}
        />
      ) : null}
    </>
  );
}
