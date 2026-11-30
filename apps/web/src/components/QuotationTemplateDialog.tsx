// Asked on every Excel download of a quotation: which of the customers' formats to use. The pop-up is drawn on its
// own, so that every Excel button (register row, record page, action bar, Document Center) offers the same choice.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError } from '../lib/api';
import { Modal } from './Modal';

export const QUOTATION_TEMPLATES = [
  { value: 'sandvik', label: 'Quotation Format_Sandvik' },
  { value: 'atlas', label: 'Quotation Format_Atlas' },
  { value: 'wirtgen', label: 'Quotation Format_Wirtgen' },
  { value: 'steelcase-q4', label: 'Quotation Format_Steelcase q4' },
  { value: 'steelcase-q5', label: 'Quotation Format_Steelcase q5' },
  { value: 'standard', label: 'Standard Excel (data only)' },
] as const;
export type QuotationTemplate = (typeof QUOTATION_TEMPLATES)[number]['value'];

function Chooser({ onPick, onClose }: { onPick: (t: QuotationTemplate) => void; onClose: () => void }) {
  const [template, setTemplate] = useState<QuotationTemplate>('sandvik');
  return (
    <Modal
      size="sm"
      title="Download quotation in Excel"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={() => onPick(template)}>
            Download
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="quotation-template">Excel format</label>
        <select id="quotation-template" value={template} onChange={(e) => setTemplate(e.target.value as QuotationTemplate)}>
          {QUOTATION_TEMPLATES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
    </Modal>
  );
}

/** Resolves with the chosen format; closing the pop-up cancels the download. */
export function chooseQuotationTemplate(): Promise<QuotationTemplate> {
  return new Promise((resolve, reject) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (finish: () => void): void => {
      // unmounted after the click has been handled
      setTimeout(() => {
        root.unmount();
        host.remove();
      }, 0);
      finish();
    };
    root.render(
      <Chooser
        onPick={(t) => done(() => resolve(t))}
        onClose={() => done(() => reject(new ApiError(0, 'CANCELLED', 'Download cancelled.')))}
      />,
    );
  });
}
