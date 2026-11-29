// The GST tax invoice in every format it is shared in. The caller has already checked access to the invoice.
import { invoiceDoc } from './data';
import { invoiceWord } from './docx';
import { invoiceHtml } from './html';
import { invoicePdf } from './pdf';

export type InvoiceFormat = 'html' | 'pdf' | 'word';
export interface InvoiceFile {
  buffer: Buffer;
  contentType: string;
  filename: string;
  number: string;
}

export async function invoiceFile(invoiceId: string, format: InvoiceFormat, copy: string): Promise<InvoiceFile> {
  const doc = await invoiceDoc(invoiceId, copy);
  const base = `Tax-Invoice-${doc.number.replace(/[^A-Za-z0-9]+/g, '-')}`;
  if (format === 'html')
    return { buffer: Buffer.from(invoiceHtml(doc), 'utf8'), contentType: 'text/html; charset=utf-8', filename: `${base}.html`, number: doc.number };
  if (format === 'word')
    return {
      buffer: await invoiceWord(doc),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filename: `${base}.docx`,
      number: doc.number,
    };
  return { buffer: await invoicePdf(doc), contentType: 'application/pdf', filename: `${base}.pdf`, number: doc.number };
}
