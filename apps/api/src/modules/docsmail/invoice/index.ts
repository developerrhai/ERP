// The GST tax invoice and the quotation in every format they are shared in. The caller has already checked access.
import { invoiceDoc } from './data';
import { invoiceWord } from './docx';
import { invoiceHtml } from './html';
import { invoicePdf } from './pdf';
import type { InvoiceDoc, Pair } from './model';
import { quotationDoc } from './quotation';

export type InvoiceFormat = 'html' | 'pdf' | 'word';
export interface InvoiceFile {
  buffer: Buffer;
  contentType: string;
  filename: string;
  number: string;
}

export async function invoiceFile(invoiceId: string, format: InvoiceFormat, copy: string): Promise<InvoiceFile> {
  return fileOf(await invoiceDoc(invoiceId, copy), 'Tax-Invoice', format);
}

/** The quotation in the same design. `extra` are the custom fields switched on for its printed copy. */
export async function quotationFile(quotationId: string, format: InvoiceFormat, extra: Pair[] = []): Promise<InvoiceFile> {
  return fileOf(await quotationDoc(quotationId, extra), 'Quotation', format);
}

async function fileOf(doc: InvoiceDoc, prefix: string, format: InvoiceFormat): Promise<InvoiceFile> {
  const base = `${prefix}-${doc.number.replace(/[^A-Za-z0-9]+/g, '-')}`;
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
