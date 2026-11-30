// Reads one sales invoice with everything printed on it. Nothing is invented: a block without data (no IRN, no
// e-way bill, no LUT number, no signature picture) is left out of the printed invoice.
// The caller has already checked that the person may see this invoice.
import QRCode from 'qrcode';
import { prisma } from '../../../core/db/prisma';
import { groupIndian, rupeesInWords } from '../../../core/pdf/amount-words';
import { Errors } from '../../../core/http/errors';
import { defaultStorage } from '../../../core/storage';
import { query } from '../../procurement/core';
import type { Row } from '../../procurement/core';
import { resolveGstPct } from '../../procurement/po-service';
import { settingsService } from '../../settings/service';
import { DECLARATION, longDate, totalQuantityOf } from './model';
import type { InvoiceDoc, InvoiceImage, InvoiceParty, Pair } from './model';

export const S = (v: unknown): string => (v === null || v === undefined ? '' : String(v as string | number).trim());
export const N = (v: unknown): number => Number(S(v) || '0');
export const money = (v: number): string => groupIndian(v, 2);
export const qtyText = (v: number): string => String(Math.round(v * 1000) / 1000);
export const words = (amount: number): string => rupeesInWords(amount).replace(/^Rupees/, 'INR');
export const lines = (...parts: unknown[]): string[] => parts.map(S).filter(Boolean);
export const pairs = (list: [string, unknown][]): Pair[] => list.map(([label, value]) => ({ label, value: S(value) })).filter((p) => p.value !== '');
export const one = async (sql: string, ...args: unknown[]): Promise<Row | undefined> => (await query(prisma, sql, ...args))[0];

/** A PNG or JPEG stored in the ERP with its pixel size; anything else cannot be drawn and is left out. */
export function imageOf(data: Buffer | null | undefined): InvoiceImage | null {
  if (!data || data.length < 24) return null;
  if (data.readUInt32BE(0) === 0x89504e47) return { data, type: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data[0] === 0xff && data[1] === 0xd8) {
    let at = 2;
    while (at + 9 < data.length && data[at] === 0xff) {
      const marker = data[at + 1] ?? 0;
      // start-of-frame markers carry the size
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { data, type: 'jpg', height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
      at += 2 + data.readUInt16BE(at + 2);
    }
  }
  return null;
}
const storedImage = async (fileId: unknown): Promise<InvoiceImage | null> => {
  if (!S(fileId)) return null;
  const file = await defaultStorage.get(S(fileId)).catch(() => null);
  return imageOf(file?.buffer);
};

/** a description may hold several specification lines: new lines, or " | " where only one line can be typed */
export const detailLines = (text: string): string[] => text.split(/\r?\n|\s\|\s/).map((x) => x.trim()).filter(Boolean);

/** The address of a customer of one kind (billing / shipping), else the default one, else any. */
export async function addressOf(customerId: string, kind: 'BILL' | 'SHIP'): Promise<Row | undefined> {
  return one(
    `SELECT line1, line2, city, district, pincode, state_code, country, gstin FROM customer_addresses WHERE customer_id = $1::uuid
      ORDER BY (upper(type) LIKE $2) DESC, is_default DESC, label NULLS LAST, id LIMIT 1`,
    customerId,
    `${kind}%`,
  );
}

export function partyOf(customer: Row, address: Row | undefined, stateName: (code: string) => string): InvoiceParty {
  const code = S(address?.state_code) || S(customer.state_code);
  const cityLine = [S(address?.city), S(address?.district) !== S(address?.city) ? S(address?.district) : ''].filter(Boolean).join(', ');
  return {
    name: S(customer.legal_name) || S(customer.name),
    address: lines(address?.line1, address?.line2, [cityLine, S(address?.pincode)].filter(Boolean).join(' - '), [stateName(code), S(address?.country)].filter(Boolean).join(', ')),
    gstin: S(address?.gstin) || S(customer.gstin),
    state: stateName(code),
    stateCode: code,
    vendorCode: S(customer.vendor_code),
  };
}

export const istNow = (): { date: string; time: string } => {
  const iso = new Date(Date.now() + 19_800_000).toISOString();
  return { date: longDate(iso.slice(0, 10)), time: iso.slice(11, 16) };
};

/** The head of the document: who issues it (plant, company and letterhead settings), with the logo. */
export async function issuerOf(unitId: string) {
  const [unit, company, letterhead] = await Promise.all([
    one(`SELECT * FROM units WHERE id = $1::uuid`, unitId),
    one(`SELECT * FROM companies ORDER BY created_at LIMIT 1`),
    settingsService.getLetterhead(),
  ]);
  const lh = letterhead.value;
  // unpaginated: the fixed list of GST state codes
  const states = new Map((await query(prisma, `SELECT code, name FROM gst_states ORDER BY code LIMIT 100`)).map((x) => [S(x.code), S(x.name)]));
  const stateName = (code: string): string => states.get(code) ?? '';
  const gstin = S(unit?.gstin) || S(company?.gstin) || lh.gstin;
  const sellerState = S(unit?.state_code) || gstin.slice(0, 2);
  // as on the client's invoice: the street, then "Pune - 411062, Maharashtra, India" on one line
  const cityPin = [S(unit?.city), S(unit?.pincode)].filter(Boolean).join(' - ');
  const unitAddress = lines(unit?.address, [cityPin, stateName(sellerState), 'India'].filter(Boolean).join(', '));
  // the letterhead address stands in only while no branch has an address of its own: otherwise it belongs to another
  // branch, and a branch without one prints its name and what is known of it
  const borrow =
    !S(unit?.address) && !(await one(`SELECT 1 AS found FROM units WHERE COALESCE(address, '') <> '' LIMIT 1`));
  const seller: InvoiceDoc['seller'] = {
    name: (lh.legalName || S(company?.legal_name) || lh.companyName).toUpperCase(),
    // the set-up screen's placeholder text is never printed as an address
    address: S(unit?.address)
      ? unitAddress
      : borrow && lh.address && !/^configure /i.test(lh.address)
        ? lines(lh.address)
        : lines(unit?.name, ...unitAddress),
    gstin,
    pan: lh.pan || S(company?.pan) || gstin.slice(2, 12),
    state: stateName(sellerState),
    stateCode: sellerState,
    email: S(unit?.email) || lh.email,
    phone: S(unit?.phone) || lh.phone,
  };
  return {
    lh,
    seller,
    unitAddress,
    stateName,
    logo: await storedImage(lh.logoFileId),
    signatureImage: () => storedImage(lh.signatureFileId),
    // the line "Authorised Signatory" is always printed; only a person's name or title is added above it
    signatory: /^authori[sz]ed signatory$/i.test(lh.signatory.trim()) ? '' : lh.signatory,
  };
}

/** The branch a document is billed from, as it will print, and what Unit Master still lacks for it. */
export async function billingBranch(unitId: string) {
  const [{ seller }, unit] = await Promise.all([issuerOf(unitId), one(`SELECT code, name, address, city, pincode, gstin FROM units WHERE id = $1::uuid`, unitId)]);
  const needed: [string, unknown][] = [['street address', unit?.address], ['city', unit?.city], ['pincode', unit?.pincode], ['GSTIN', unit?.gstin]];
  return {
    code: S(unit?.code),
    name: S(unit?.name),
    address: seller.address,
    gstin: seller.gstin,
    missing: needed.filter(([, v]) => !S(v)).map(([label]) => label),
  };
}

export async function invoiceDoc(invoiceId: string, copyName: string): Promise<InvoiceDoc> {
  const inv = await one(`SELECT * FROM sales_invoices WHERE id = $1::uuid AND deleted_at IS NULL`, invoiceId);
  if (!inv) throw Errors.notFound('Invoice not found.');
  const [issuer, customer, order] = await Promise.all([
    issuerOf(S(inv.unit_id)),
    one(`SELECT * FROM customers WHERE id = $1::uuid`, S(inv.customer_id)),
    one(
      `SELECT o.customer_po_no, o.customer_po_date, o.ship_to, o.number, p.name AS terms
         FROM sales_orders o LEFT JOIN payment_terms p ON p.id = o.payment_term_id WHERE o.id = $1::uuid`,
      S(inv.order_id) || '00000000-0000-0000-0000-000000000000',
    ),
  ]);
  if (!customer) throw Errors.notFound('Customer not found.');
  const { lh, seller, unitAddress, stateName } = issuer;
  const gstin = seller.gstin;

  // unpaginated: the lines of one invoice
  const rows = await query(
    prisma,
    `SELECT l.*, i.code AS item_code, i.name AS item_name, i.part_number, ol.part_no, ol.colour,
            d.number AS challan_no, d.dispatch_date, d.vehicle_no, d.ship_to AS challan_ship_to
       FROM sales_invoice_lines l
       LEFT JOIN items i ON i.id = l.item_id
       LEFT JOIN sales_order_lines ol ON ol.id = l.order_line_id
       LEFT JOIN sales_dispatch_lines dl ON dl.id = l.dispatch_line_id
       LEFT JOIN sales_dispatches d ON d.id = dl.dispatch_id
      WHERE l.invoice_id = $1::uuid ORDER BY l.line_no`,
    invoiceId,
  );

  const igst = N(inv.igst);
  const cgst = N(inv.cgst);
  const sgst = N(inv.sgst);
  const tax = cgst + sgst + igst;
  const zeroRatedParty = ['SEZ', 'OVERSEAS'].includes(S(customer.gst_registration_type));
  const layout = zeroRatedParty && tax === 0 ? 'EXPORT' : 'STANDARD';
  const posted = S(inv.status) === 'Posted';
  const cancelled = S(inv.status) === 'Cancelled';
  const number = S(inv.number);
  const date = longDate(inv.invoice_date);

  const printed = rows.map((l, i) => {
    const name = S(l.item_name);
    const description = detailLines(S(l.description));
    const code = S(l.part_no) || S(l.part_number) || S(l.item_code);
    const colour = S(l.colour) ? [`Colour shade: ${S(l.colour)}`] : [];
    // standard: part number in bold, then what it is. export: product name in bold, then its specification.
    const title = layout === 'STANDARD' ? code || name : name || description[0] || code;
    const rest = layout === 'STANDARD' ? (description.length ? description : [name]) : description.filter((x) => x !== title);
    return {
      no: String(i + 1),
      title,
      details: [...rest.filter((x) => x && x !== title), ...colour],
      hsn: S(l.hsn_sac),
      qty: qtyText(N(l.qty)),
      unit: S(l.uom),
      rate: money(N(l.rate)),
      discount: N(l.discount_pct) ? String(N(l.discount_pct)) : '',
      amount: money(N(l.taxable)),
    };
  });

  /** "CGST @ 9%" when every taxed line has the same rate, else just "CGST". */
  const rates = [...new Set(rows.map((l) => N(l.gst_pct)))];
  const at = (label: string, share: number): string => (rates.length === 1 && rates[0] !== undefined ? `${label} @ ${rates[0] * share}%` : label);
  const totals: Pair[] = [{ label: 'Taxable value', value: money(N(inv.taxable)) }];
  if (N(inv.freight)) totals.push({ label: 'Freight', value: money(N(inv.freight)) });
  if (S(inv.regime) === 'INTRA' && layout === 'STANDARD') {
    totals.push({ label: at('CGST', 0.5), value: money(cgst) }, { label: at('SGST', 0.5), value: money(sgst) });
  } else {
    totals.push({ label: layout === 'EXPORT' ? 'IGST @ 0%' : at('IGST', 1), value: money(igst) });
  }
  if (N(inv.round_off)) totals.push({ label: 'Round off', value: money(N(inv.round_off)) });

  // ---- e-invoice: only what the portal returned
  const recorded = await one(
    `SELECT irn, ack_no, ack_date, signed_qr FROM einvoice_records WHERE doc_id = $1::uuid AND cancelled_at IS NULL AND irn IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
    invoiceId,
  );
  const irn = S(recorded?.irn) || S(inv.irn);
  const signedQr = S(recorded?.signed_qr) || S(inv.signed_qr);
  const einvoice = irn
    ? {
        irn,
        ackNo: S(recorded?.ack_no) || S(inv.ack_no),
        ackDate: longDate(recorded?.ack_date ?? inv.ack_date),
        qr: signedQr ? imageOf(await QRCode.toBuffer(signedQr, { errorCorrectionLevel: 'M', margin: 0, width: 480 })) : null,
      }
    : null;

  const eway = await one(`SELECT * FROM eway_bills WHERE invoice_id = $1::uuid AND cancelled_at IS NULL ORDER BY created_at DESC LIMIT 1`, invoiceId);
  const ewbNo = S(eway?.ewb_no) || S(inv.ewb_no);
  const challans = [...new Map(rows.filter((r) => S(r.challan_no)).map((r) => [S(r.challan_no), r])).values()];

  const references = pairs([
    ['Buyer order', order?.customer_po_no],
    ['Order date', longDate(order?.customer_po_date)],
    // the client's invoice quotes its own number and date as the reference; the export layout shows them in the LUT box
    ['Reference', layout === 'STANDARD' ? number : ''],
    ['Reference date', layout === 'STANDARD' && number ? date : ''],
    ['Delivery challan', challans.map((c) => S(c.challan_no)).join(', ')],
    ['Challan date', longDate(challans[0]?.dispatch_date)],
    ['e-Way bill', ewbNo],
    ['Vehicle no.', S(eway?.vehicle_no) || S(challans[0]?.vehicle_no)],
    ['Payment terms', order?.terms],
    ['Due date', longDate(inv.due_date)],
    // required on the face of an inter-state invoice
    ['Place of supply', S(inv.regime) === 'INTRA' && !zeroRatedParty ? '' : [stateName(S(inv.customer_state)), S(inv.customer_state)].filter(Boolean).join(', code ')],
  ]);

  // ---- ship to: what was typed on the challan or the order, else the customer's shipping address
  const billAddress = await addressOf(S(inv.customer_id), 'BILL');
  const buyer = partyOf(customer, billAddress, stateName);
  const shipAddress = await addressOf(S(inv.customer_id), 'SHIP');
  const typedShipTo = S(challans[0]?.challan_ship_to) || S(order?.ship_to);
  const shipTo: InvoiceParty = typedShipTo ? { ...buyer, address: detailLines(typedShipTo) } : partyOf(customer, shipAddress, stateName);

  // ---- zero-rated supply under LUT
  let lut: InvoiceDoc['lut'] = null;
  let exportStatement = '';
  const sez = S(customer.gst_registration_type) === 'SEZ';
  if (zeroRatedParty) {
    const who = sez ? 'SUPPLY TO SEZ UNIT OR SEZ DEVELOPER FOR AUTHORISED OPERATIONS' : 'SUPPLY MEANT FOR EXPORT';
    exportStatement = `${who} ${tax === 0 ? 'UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX' : 'ON PAYMENT OF INTEGRATED TAX'}`;
  }
  const lutNumber = S(lh.lutNumber);
  if (layout === 'EXPORT' && lutNumber) {
    let forgone = 0;
    let known = true;
    const used = new Set<number>();
    for (const l of rows) {
      const pct = await resolveGstPct(prisma, S(l.hsn_sac) || null, S(inv.invoice_date instanceof Date ? inv.invoice_date.toISOString() : inv.invoice_date).slice(0, 10));
      if (pct === null) known = false;
      else {
        forgone += (N(l.taxable) * Number(pct)) / 100;
        used.add(Number(pct));
      }
    }
    lut = {
      number: lutNumber,
      period: [longDate(lh.lutValidFrom), longDate(lh.lutValidTo)].filter(Boolean).join(' to '),
      reference: `${number} dated ${date}`,
      forgoneLabel: used.size === 1 ? `IGST forgone @ ${[...used][0]}%` : 'IGST forgone',
      forgone: known ? `INR ${money(forgone)}` : '',
    };
  }

  const now = istNow();
  return {
    kind: 'INVOICE',
    title: 'TAX INVOICE',
    numberLabel: 'Invoice no.',
    dateLabel: 'Invoice date',
    generated: 'Computer Generated Invoice',
    layout,
    number,
    date,
    // an e-invoice (with an IRN) carries no Original / Duplicate marking under its heading
    copy: posted && !irn ? (copyName === 'Original' ? 'Original for Recipient' : copyName) : '',
    stamp: cancelled ? 'CANCELLED' : posted ? '' : 'DRAFT - NOT A TAX INVOICE',
    seller,
    logo: issuer.logo,
    signature: posted ? await issuer.signatureImage() : null,
    signatory: issuer.signatory,
    einvoice,
    buyer,
    shipTo,
    references,
    exportStatement,
    lut,
    lines: printed,
    hasDiscount: printed.some((l) => l.discount !== ''),
    totalQuantity: totalQuantityOf(rows.map((l) => ({ qty: N(l.qty), unit: S(l.uom) }))),
    totals,
    grandTotal: money(N(inv.grand_total)),
    amountInWords: words(N(inv.grand_total)),
    totalTax: tax ? `INR ${money(tax)}` : '',
    taxInWords: tax ? words(tax) : 'NIL',
    // sales invoices carry no reverse charge; as on the client's own invoice, nothing is printed about it
    reverseCharge: '',
    notes: S(inv.notes),
    declaration: DECLARATION,
    printedOn: `${posted ? copyName || 'Copy' : 'Draft'} printed on ${now.date} at ${now.time}`,
    eway: ewbNo
      ? pairs([
          ['e-Way bill no.', ewbNo],
          ['Generated on', longDate(eway?.ewb_date)],
          ['Valid until', longDate(eway?.valid_until)],
          ['Invoice', `${number} dated ${date}`],
          ['IRN', irn],
          ['Supply from', [(lh.legalName || lh.companyName).toUpperCase(), ...unitAddress, `GSTIN ${gstin}`].join(', ')],
          ['Supply to', [shipTo.name, ...shipTo.address, `GSTIN ${shipTo.gstin}`].join(', ')],
          ['Goods', printed.map((l) => `${l.title} (HSN ${l.hsn}) - ${l.qty} ${l.unit}`).join('; ')],
          ['Taxable amount', `INR ${money(N(inv.taxable))}`],
          ['Total invoice value', `INR ${money(N(inv.grand_total))}`],
          ['Transporter', eway?.transporter],
          ['Transporter ID', eway?.transporter_id],
          ['Vehicle no.', S(eway?.vehicle_no) || S(challans[0]?.vehicle_no)],
          ['Approximate distance', eway?.distance_km ? `${S(eway.distance_km)} km` : ''],
        ])
      : null,
  };
}
