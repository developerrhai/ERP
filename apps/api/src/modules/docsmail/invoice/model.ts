// The GST tax invoice (and the quotation, which shares its design) as one model, drawn three ways (HTML view, PDF,
// Word) so that every copy says the same thing.
// Two layouts: STANDARD (navy, domestic supply) and EXPORT (black and white, SEZ / export under LUT without IGST).

export type InvoiceLayout = 'STANDARD' | 'EXPORT';

export interface InvoiceParty {
  name: string;
  address: string[];
  gstin: string;
  /** "Maharashtra" */
  state: string;
  stateCode: string;
  /** our code in the customer's books */
  vendorCode: string;
}

export interface InvoiceImage {
  data: Buffer;
  type: 'png' | 'jpg';
  /** pixels of the stored image, to keep its shape when scaled */
  width: number;
  height: number;
}

export interface InvoiceLine {
  no: string;
  /** bold first line: part number (standard) or product name (export) */
  title: string;
  /** further description lines; one ending in ":" is a small heading */
  details: string[];
  hsn: string;
  qty: string;
  unit: string;
  rate: string;
  discount: string;
  amount: string;
}

export interface Pair {
  label: string;
  value: string;
}

export interface InvoiceDoc {
  kind: 'INVOICE' | 'QUOTATION';
  /** the large heading and the words beside it */
  title: string;
  numberLabel: string;
  dateLabel: string;
  /** "Computer Generated Invoice" in the foot of every page */
  generated: string;
  layout: InvoiceLayout;
  number: string;
  date: string;
  /** "Original for Recipient" / "Duplicate" */
  copy: string;
  /** a document that is not final says so across the page */
  stamp: '' | 'DRAFT - NOT A TAX INVOICE' | 'DRAFT - NOT APPROVED' | 'CANCELLED';
  seller: {
    name: string;
    address: string[];
    gstin: string;
    pan: string;
    state: string;
    stateCode: string;
    email: string;
    phone: string;
  };
  logo: InvoiceImage | null;
  /** signature / stamp picture, only on a posted invoice */
  signature: InvoiceImage | null;
  signatory: string;
  /** present only when the invoice has an IRN from the e-invoice portal */
  einvoice: { irn: string; ackNo: string; ackDate: string; qr: InvoiceImage | null } | null;
  buyer: InvoiceParty;
  shipTo: InvoiceParty;
  /** buyer order, challan, e-way bill, payment terms ... only the ones that have a value */
  references: Pair[];
  /** the statutory sentence of a zero-rated supply */
  exportStatement: string;
  lut: { number: string; period: string; reference: string; forgoneLabel: string; forgone: string } | null;
  lines: InvoiceLine[];
  hasDiscount: boolean;
  totalQuantity: string;
  totals: Pair[];
  grandTotal: string;
  amountInWords: string;
  totalTax: string;
  taxInWords: string;
  reverseCharge: string;
  notes: string;
  declaration: string;
  /** "Original printed on 27-Oct-2026 at 16:22" */
  printedOn: string;
  /** e-way bill as recorded in the ERP, shown on its own page */
  eway: Pair[] | null;
}

export const DECLARATION =
  'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.';

/** "8 Nos" of the same unit, "8 Nos, 4 Kg" when the lines use different ones. */
export function totalQuantityOf(lines: readonly { qty: number; unit: string }[]): string {
  const sums = new Map<string, number>();
  for (const l of lines) sums.set(l.unit, (sums.get(l.unit) ?? 0) + l.qty);
  return [...sums].map(([unit, qty]) => `${Math.round(qty * 1000) / 1000} ${unit}`.trim()).join(', ');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-10-27 -> 27-Oct-2026 */
export function longDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const iso = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}-${MONTHS[Number(m[2]) - 1] ?? m[2]}-${m[1]}` : iso;
}
