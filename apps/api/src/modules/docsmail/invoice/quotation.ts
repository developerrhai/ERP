// Reads one sales quotation into the same model as the tax invoice, so both carry the client's header and layout.
// Our cost and margin are never printed. The caller has already checked that the person may see this quotation.
import { prisma } from '../../../core/db/prisma';
import { Errors } from '../../../core/http/errors';
import { query } from '../../procurement/core';
import { N, S, addressOf, detailLines, istNow, issuerOf, money, one, pairs, partyOf, qtyText, words } from './data';
import { longDate, totalQuantityOf } from './model';
import type { InvoiceDoc, Pair } from './model';

export async function quotationDoc(quotationId: string, extra: Pair[] = []): Promise<InvoiceDoc> {
  const q = await one(`SELECT * FROM sales_quotations WHERE id = $1::uuid AND deleted_at IS NULL`, quotationId);
  if (!q) throw Errors.notFound('Quotation not found.');
  const [issuer, customer, term, project] = await Promise.all([
    issuerOf(S(q.unit_id)),
    one(`SELECT * FROM customers WHERE id = $1::uuid`, S(q.customer_id)),
    q.payment_term_id ? one(`SELECT name FROM payment_terms WHERE id = $1::uuid`, S(q.payment_term_id)) : undefined,
    q.project_id ? one(`SELECT code FROM projects WHERE id = $1::uuid`, S(q.project_id)) : undefined,
  ]);
  if (!customer) throw Errors.notFound('Customer not found.');
  const { lh, seller, stateName } = issuer;

  // unpaginated: the lines of one quotation
  const rows = await query(
    prisma,
    `SELECT l.*, i.code AS item_code, i.name AS item_name, i.part_number
       FROM sales_quotation_lines l LEFT JOIN items i ON i.id = l.item_id
      WHERE l.quotation_id = $1::uuid ORDER BY l.line_no`,
    quotationId,
  );

  const igst = N(q.igst);
  const cgst = N(q.cgst);
  const sgst = N(q.sgst);
  const tax = cgst + sgst + igst;
  const zeroRatedParty = ['SEZ', 'OVERSEAS'].includes(S(customer.gst_registration_type));
  const layout = zeroRatedParty && tax === 0 ? 'EXPORT' : 'STANDARD';
  const status = S(q.status);
  const cancelled = status === 'Cancelled';
  const approved = status === 'Approved' || status === 'Posted';
  const number = S(q.number) || 'Draft';
  const date = longDate(q.quote_date);

  const printed = rows.map((l, i) => {
    const name = S(l.item_name);
    const description = detailLines(S(l.description));
    const code = S(l.part_no) || S(l.part_number) || S(l.item_code);
    // standard: part number in bold, then what it is. export: product name in bold, then its specification.
    const title = layout === 'STANDARD' ? code || name || description[0] || '' : name || description[0] || code;
    const rest = layout === 'STANDARD' && !description.length ? [name] : description;
    return {
      no: String(i + 1),
      title,
      details: rest.filter((x) => x && x !== title),
      hsn: S(l.hsn_sac),
      qty: qtyText(N(l.qty)),
      unit: S(l.uom),
      rate: money(N(l.rate)),
      discount: N(l.discount_pct) ? String(N(l.discount_pct)) : '',
      amount: money(N(l.taxable)),
    };
  });

  /** "CGST @ 9%" when every line has the same rate, else just "CGST". */
  const rates = [...new Set(rows.map((l) => N(l.gst_pct)))];
  const at = (label: string, share: number): string => (rates.length === 1 && rates[0] !== undefined ? `${label} @ ${rates[0] * share}%` : label);
  const totals: Pair[] = [{ label: 'Taxable value', value: money(N(q.taxable)) }];
  if (S(q.regime) === 'INTRA' && layout === 'STANDARD') {
    totals.push({ label: at('CGST', 0.5), value: money(cgst) }, { label: at('SGST', 0.5), value: money(sgst) });
  } else {
    totals.push({ label: layout === 'EXPORT' ? 'IGST @ 0%' : at('IGST', 1), value: money(igst) });
  }
  if (N(q.round_off)) totals.push({ label: 'Round off', value: money(N(q.round_off)) });

  const buyer = partyOf(customer, await addressOf(S(q.customer_id), 'BILL'), stateName);
  const shipTo = partyOf(customer, await addressOf(S(q.customer_id), 'SHIP'), stateName);

  const references = [
    ...pairs([
      ['Reference / enquiry no.', q.customer_ref],
      ['Valid until', longDate(q.valid_until)],
      ['Buyer order', q.customer_po_no],
      ['Delivery date', longDate(q.delivery_date)],
      ['Payment terms', term?.name],
      ['Revision', N(q.revision_no) ? q.revision_no : ''],
      ['Project number', project?.code],
      ['Place of supply', S(q.regime) === 'INTRA' && !zeroRatedParty ? '' : [buyer.state, buyer.stateCode].filter(Boolean).join(', code ')],
    ]),
    ...extra.filter((x) => x.value !== ''),
  ];

  const lutNumber = S(lh.lutNumber);
  const now = istNow();
  return {
    kind: 'QUOTATION',
    title: 'QUOTATION',
    numberLabel: 'Quotation no.',
    dateLabel: 'Quotation date',
    generated: 'Computer Generated Quotation',
    layout,
    number,
    date,
    copy: '',
    stamp: cancelled ? 'CANCELLED' : approved ? '' : 'DRAFT - NOT APPROVED',
    seller,
    logo: issuer.logo,
    signature: approved ? await issuer.signatureImage() : null,
    signatory: issuer.signatory,
    einvoice: null,
    buyer,
    shipTo,
    references,
    exportStatement: '',
    lut:
      layout === 'EXPORT' && lutNumber
        ? {
            number: lutNumber,
            period: [longDate(lh.lutValidFrom), longDate(lh.lutValidTo)].filter(Boolean).join(' to '),
            reference: `${number} dated ${date}`,
            forgoneLabel: '',
            forgone: '',
          }
        : null,
    lines: printed,
    hasDiscount: printed.some((l) => l.discount !== ''),
    totalQuantity: totalQuantityOf(rows.map((l) => ({ qty: N(l.qty), unit: S(l.uom) }))),
    totals,
    grandTotal: money(N(q.grand_total)),
    amountInWords: words(N(q.grand_total)),
    totalTax: tax ? `INR ${money(tax)}` : '',
    taxInWords: tax ? words(tax) : 'NIL',
    // the declaration and the reverse-charge line belong to a tax invoice, not to an offer
    reverseCharge: '',
    notes: S(q.notes),
    declaration: '',
    printedOn: `${approved ? 'Printed' : cancelled ? 'Cancelled copy printed' : 'Draft printed'} on ${now.date} at ${now.time}`,
    eway: null,
  };
}
