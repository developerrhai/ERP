// The tax invoice on screen, exactly as it will be shared: the server's HTML view in a frame, with the PDF, Word,
// print and e-mail buttons beside it. Looking at the preview does not use up the "Original" copy.
import { useRef, useState } from 'react';
import { EmailDocDialog } from '../../components/EmailDocDialog';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/Toast';
import { docsMailApi, saveFile } from '../../lib/docsMailApi';
import { toUiMessage } from '../../lib/errors';
import { useLoad } from '../../lib/useLoad';
import { ErrorBox } from '../finance/shared';
import './invoice-preview.css';

export function InvoicePreview({ invoiceId, number, onClose }: { invoiceId: string; number: string; onClose: () => void }) {
  const toast = useToast();
  const frame = useRef<HTMLIFrameElement>(null);
  const [mail, setMail] = useState(false);
  const page = useLoad(async () => (await docsMailApi.print('sales-invoices', invoiceId, 'html')).blob.text(), [invoiceId]);

  const save = async (kind: 'letterhead' | 'word', extension: string): Promise<void> => {
    try {
      saveFile(await docsMailApi.print('sales-invoices', invoiceId, kind), `Tax-Invoice-${number.replace(/[^A-Za-z0-9]+/g, '-')}.${extension}`);
    } catch (e) {
      toast(toUiMessage(e));
    }
  };

  if (mail) return <EmailDocDialog docType="sales-invoices" docId={invoiceId} onClose={() => setMail(false)} />;
  return (
    <Modal
      title={`Tax Invoice ${number}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn" disabled={!page.data} onClick={() => frame.current?.contentWindow?.print()}>
            Print
          </button>
          <button type="button" className="btn" onClick={() => void save('word', 'docx')}>
            Download Word
          </button>
          <button type="button" className="btn" onClick={() => void save('letterhead', 'pdf')}>
            Download PDF
          </button>
          <button type="button" className="btn primary" onClick={() => setMail(true)}>
            Email invoice
          </button>
        </>
      }
    >
      <ErrorBox message={page.error} />
      {page.data ? (
        // no script runs inside the frame; same origin only so that it can be printed
        <iframe ref={frame} className="invoice-frame" title={`Tax Invoice ${number}`} sandbox="allow-same-origin allow-modals" srcDoc={page.data} />
      ) : page.error ? null : (
        <p role="status">Preparing the invoice…</p>
      )}
    </Modal>
  );
}
