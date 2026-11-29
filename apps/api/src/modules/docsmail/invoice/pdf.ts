// The PDF of the tax invoice, drawn to the same design as the HTML view (A4, standard and export layouts).
import { drawLine, finishPdf, isDevanagari, lineHeight, newPdf, textWidth, wrapText } from '../../../core/pdf/index';
import type { InvoiceDoc, InvoiceImage, InvoiceParty } from './model';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 30;
const WIDTH = PAGE_W - LEFT * 2;
const RIGHT = LEFT + WIDTH;
/** content stops here; the footer lives below */
const BOTTOM = PAGE_H - 52;

interface Theme {
  ink: string;
  band: string;
  headInk: string;
  rule: string;
  zebra: string | null;
  muted: string;
}
const THEMES: Record<InvoiceDoc['layout'], Theme> = {
  STANDARD: { ink: '#1b3448', band: '#1b3448', headInk: '#ffffff', rule: '#dfe4e9', zebra: '#f5f7f9', muted: '#5b6b7a' },
  EXPORT: { ink: '#111111', band: '#efefef', headInk: '#111111', rule: '#bbbbbb', zebra: null, muted: '#555555' },
};

interface Style {
  size?: number;
  bold?: boolean;
  color?: string;
  align?: 'left' | 'right' | 'center';
}

interface Column {
  key: string;
  label: string;
  width: number;
  right?: boolean;
}

export async function invoicePdf(d: InvoiceDoc): Promise<Buffer> {
  const doc = newPdf({ title: `${d.kind === 'QUOTATION' ? 'Quotation' : 'Tax Invoice'} ${d.number}`, author: d.seller.name, margin: LEFT });
  // pages are broken by hand, so text near the foot must never open a page by itself
  doc.page.margins.bottom = 0;
  doc.on('pageAdded', () => {
    doc.page.margins.bottom = 0;
  });
  const theme = THEMES[d.layout];
  let y = 26;

  const style = (s: Style = {}) => ({ size: s.size ?? 8.5, bold: s.bold ?? false, color: s.color ?? theme.ink });
  /** an invoice is set closely; Hindi / Marathi text keeps the taller line its vowel signs need */
  const step = (text: string, size: number): number => ([...text].some((c) => isDevanagari(c.codePointAt(0) ?? 0)) ? lineHeight(size) : size * 1.31);
  const line = (text: string, x: number, at: number, s: Style = {}, width?: number): number => {
    drawLine(doc, text, x, at, { ...style(s), ...(width !== undefined ? { width, align: s.align ?? 'left' } : {}) });
    return at + step(text, s.size ?? 8.5);
  };
  const para = (text: string, x: number, at: number, width: number, s: Style = {}): number =>
    wrapText(doc, text, width, style(s)).reduce((cy, part) => line(part, x, cy, { ...s, align: s.align ?? 'left' }, width), at);
  const paraHeight = (text: string, width: number, s: Style = {}): number =>
    wrapText(doc, text, width, style(s)).reduce((h, part) => h + step(part, s.size ?? 8.5), 0);
  const rule = (at: number, x1 = LEFT, x2 = RIGHT): void => {
    doc.save().moveTo(x1, at).lineTo(x2, at).lineWidth(0.7).strokeColor(theme.rule).stroke().restore();
  };
  const box = (x: number, at: number, w: number, h: number): void => {
    doc.save().rect(x, at, w, h).lineWidth(0.7).strokeColor(theme.rule).stroke().restore();
  };
  const fill = (x: number, at: number, w: number, h: number, color: string): void => {
    doc.save().rect(x, at, w, h).fill(color).restore();
  };
  const picture = (img: InvoiceImage, x: number, at: number, maxW: number, maxH: number, centre = false): number => {
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    try {
      doc.image(img.data, centre ? x + (maxW - w) / 2 : x, at, { width: w, height: h });
    } catch {
      return at; // a picture that cannot be read is left out
    }
    return at + h;
  };
  /** an IRN is one long word: break it into two printed lines */
  const irnLines = (irn: string): string[] => (irn.length > 44 ? [`IRN: ${irn.slice(0, 44)}-`, irn.slice(44)] : [`IRN: ${irn}`]);
  const ensure = (height: number): boolean => {
    if (y + height <= BOTTOM) return false;
    doc.addPage();
    y = 30;
    return true;
  };

  const partyHeight = (p: InvoiceParty, w: number): number => {
    let h = 18 + paraHeight(p.name, w, { bold: true });
    for (const a of p.address) h += paraHeight(a, w);
    if (p.gstin) h += step(p.gstin, 8.5);
    return h + paraHeight(stateLine(p), w);
  };
  const stateLine = (p: InvoiceParty): string => {
    const exp = d.layout === 'EXPORT';
    return [p.state ? (exp ? p.state : `State: ${p.state}`) : '', p.stateCode ? `${exp ? 'State code' : 'Code'}: ${p.stateCode}` : '', p.vendorCode ? `Vendor code: ${p.vendorCode}` : ''].filter(Boolean).join(' | ');
  };
  const party = (title: string, p: InvoiceParty, x: number, at: number, w: number): number => {
    let cy = line(title, x, at, { size: 9, bold: true }) + 5;
    cy = para(p.name, x, cy, w, { bold: true });
    for (const a of p.address) cy = para(a, x, cy, w);
    if (p.gstin) cy = line(`GSTIN: ${p.gstin}`, x, cy, { bold: true });
    return para(stateLine(p), x, cy, w);
  };

  const einvoice = (x: number, at: number, w: number): number => {
    const e = d.einvoice;
    if (!e) return at;
    let cy = at;
    const indent = textWidth(doc, 'IRN: ', style({ size: 7.6 }));
    irnLines(e.irn).forEach((l, i) => {
      cy = para(l, x + (i ? indent : 0), cy, w - (i ? indent : 0), { size: 7.6 });
    });
    const ack = [e.ackNo ? `Ack. No.: ${e.ackNo}` : '', e.ackDate ? `Ack. Date: ${e.ackDate}` : ''].filter(Boolean).join('   |   ');
    return ack ? para(ack, x, cy + 1, w, { size: 7.6 }) : cy;
  };

  // ------------------------------------------------------------------------------------------------ head
  const s = d.seller;
  if (d.layout === 'STANDARD') {
    line(d.title, LEFT, y, { size: 23, bold: true });
    if (d.copy) line(d.copy, LEFT, y + 31, { size: 7.5, color: theme.muted });
    line(d.numberLabel.toUpperCase(), 388, y + 8, { size: 7.2, color: theme.muted });
    line(d.number, 466, y + 5, { size: d.number.length > 16 ? 9.5 : 12, bold: true });
    line(d.dateLabel.toUpperCase(), 388, y + 27, { size: 7.2, color: theme.muted });
    line(d.date, 466, y + 25, { size: 10.5, bold: true });
    y += 44;
    rule(y);
    y += 8;
    const qrSize = d.einvoice?.qr ? 94 : 0;
    const leftW = WIDTH - qrSize - 14;
    let cy = y;
    if (d.logo) cy = picture(d.logo, LEFT, cy, 130, 34) + 4;
    cy = para(s.name, LEFT, cy, leftW, { size: 14.5, bold: true }) + 3;
    for (const a of s.address) cy = para(a, LEFT, cy, leftW);
    const ids = [s.gstin ? `GSTIN: ${s.gstin}` : '', s.pan ? `PAN: ${s.pan}` : ''].filter(Boolean).join('   |   ');
    if (ids) cy = para(ids, LEFT, cy + 4, leftW, { size: 9.4, bold: true }) + 2;
    cy = para(`State: ${s.state}   |   State code: ${s.stateCode}`, LEFT, cy, leftW);
    if (d.einvoice) {
      cy = line('E-INVOICE DETAILS', LEFT, cy + 5, { size: 8, bold: true }) + 2;
      cy = einvoice(LEFT, cy, leftW);
    }
    if (d.einvoice?.qr) picture(d.einvoice.qr, RIGHT - qrSize, y + 2, qrSize, qrSize);
    y = Math.max(cy, y + qrSize) + 6;
    if (d.exportStatement) y = para(d.exportStatement, LEFT, y, WIDTH, { size: 8.5, bold: true }) + 4;
    rule(y);
    y += 8;
    const half = (WIDTH - 18) / 2;
    const bottom = Math.max(party('BILL TO', d.buyer, LEFT, y, half), party('SHIP TO', d.shipTo, LEFT + half + 18, y, half));
    y = bottom + 8;
    rule(y);
    y += 8;
    const rows = Math.ceil(d.references.length / 2);
    for (let i = 0; i < rows; i += 1) {
      const a = d.references[i * 2];
      const b = d.references[i * 2 + 1];
      const ay = a ? para(`${a.label}: ${a.value}`, LEFT, y, half, { bold: i === 0 }) : y;
      const by = b ? para(`${b.label}: ${b.value}`, LEFT + half + 18, y, half) : y;
      y = Math.max(ay, by) + 1;
    }
    y += 6;
  } else {
    if (d.logo) y = picture(d.logo, LEFT, y, 150, 36) + 4;
    y = para(s.name, LEFT, y, WIDTH, { size: 17.5, bold: true }) + 3;
    y = para(s.address.join(', '), LEFT, y, WIDTH, { size: 8.2 });
    y = para([s.gstin ? `GSTIN: ${s.gstin}` : '', s.pan ? `PAN: ${s.pan}` : '', `${s.state}, Code: ${s.stateCode}`].filter(Boolean).join('  |  '), LEFT, y + 2, WIDTH, { size: 8.2 });
    const contact = [s.email ? `Email: ${s.email}` : '', d.lut ? `LUT / Bond No.: ${d.lut.number}` : ''].filter(Boolean).join('  |  ');
    if (contact) y = para(contact, LEFT, y + 2, WIDTH, { size: 8.2 });
    y += 7;
    rule(y);
    y += 5;
    line(d.title, LEFT, y, { size: 19.5, bold: true });
    if (d.copy) line(d.copy, LEFT, y + 27, { size: 7.5, color: theme.muted });
    line(d.numberLabel.toUpperCase(), 336, y + 4, { size: 7, color: theme.muted });
    line(d.number, 336, y + 16, { size: d.number.length > 18 ? 9.5 : 11, bold: true });
    line('DATE', 475, y + 4, { size: 7, color: theme.muted });
    line(d.date, 475, y + 16, { size: 10, bold: true });
    y += d.copy ? 40 : 33;
    if (d.exportStatement) y = para(d.exportStatement, LEFT, y, WIDTH, { size: 8.4, bold: true }) + 8;
    else y += 9;
    // references box with the QR code
    const qrSize = d.einvoice?.qr ? 86 : 0;
    const inner = WIDTH - 22 - qrSize - 10;
    const top = y;
    let cy = line(d.einvoice ? 'E-INVOICE & ORDER REFERENCES' : d.kind === 'QUOTATION' ? 'QUOTATION REFERENCES' : 'ORDER REFERENCES', LEFT + 11, y + 8, { size: 8.6, bold: true }) + 4;
    cy = einvoice(LEFT + 11, cy, inner) + 3;
    const halfRef = (inner - 10) / 2;
    for (let i = 0; i < d.references.length; i += 2) {
      const a = d.references[i]!;
      const b = d.references[i + 1];
      const ay = para(`${a.label}: ${a.value}`, LEFT + 11, cy, halfRef, { size: 7.8 });
      const by = b ? para(`${b.label}: ${b.value}`, LEFT + 11 + halfRef + 10, cy, halfRef, { size: 7.8 }) : cy;
      cy = Math.max(ay, by) + 1;
    }
    const boxH = Math.max(cy - top, qrSize + 12) + 5;
    box(LEFT, top, WIDTH, boxH);
    if (d.einvoice?.qr) picture(d.einvoice.qr, RIGHT - qrSize - 10, top + 8, qrSize, qrSize);
    y = top + boxH + 10;
    const half = (WIDTH - 16) / 2;
    const h = Math.max(partyHeight(d.buyer, half - 22), partyHeight(d.shipTo, half - 22)) + 14;
    box(LEFT, y, half, h);
    box(LEFT + half + 16, y, half, h);
    party('BILL TO', d.buyer, LEFT + 11, y + 8, half - 22);
    party('SHIP TO', d.shipTo, LEFT + half + 27, y + 8, half - 22);
    y += h + 10;
    if (d.lut) {
      box(LEFT, y, WIDTH, 44);
      line(`LUT / Bond No.: ${d.lut.number}`, LEFT + 11, y + 8, { size: 8.6, bold: true });
      if (d.lut.period) line(`Period: ${d.lut.period}`, LEFT + half + 16, y + 8, { size: 7.8 });
      line(`Reference: ${d.lut.reference}`, LEFT + 11, y + 25, { size: 7.8 });
      if (d.lut.forgone) line(`${d.lut.forgoneLabel}: ${d.lut.forgone}`, LEFT + half + 16, y + 25, { size: 7.8 });
      y += 54;
    }
  }

  // ------------------------------------------------------------------------------------------------ items
  const standard = d.layout === 'STANDARD';
  const fixed: Column[] = [
    { key: 'hsn', label: 'HSN/SAC', width: 56 },
    ...(standard
      ? [
          { key: 'qty', label: 'Qty.', width: 34, right: true },
          { key: 'unit', label: 'Unit', width: 34 },
        ]
      : [{ key: 'qty', label: 'Quantity', width: 56 }]),
    { key: 'rate', label: 'Rate (INR)', width: 62, right: true },
    ...(d.hasDiscount ? [{ key: 'discount', label: 'Disc %', width: 36, right: true }] : []),
    { key: 'amount', label: 'Amount (INR)', width: 74, right: true },
  ];
  const used = fixed.reduce((n, c) => n + c.width, 0);
  const columns: Column[] = [{ key: 'no', label: 'No.', width: 24 }, { key: 'item', label: standard ? 'Item code / Description' : 'Description / Specifications', width: WIDTH - used - 24 }, ...fixed];
  const PAD = 6;
  const cellLines = (top: number, height: number): void => {
    if (standard) return;
    let x = LEFT;
    for (const c of columns) {
      box(x, top, c.width, height);
      x += c.width;
    }
  };
  const tableHead = (): void => {
    fill(LEFT, y, WIDTH, 22, theme.band);
    let x = LEFT;
    for (const c of columns) {
      line(c.label, x + PAD, y + 6, { size: 7.8, bold: true, color: theme.headInk, align: c.right ? 'right' : 'left' }, c.width - PAD * 2);
      x += c.width;
    }
    cellLines(y, 22);
    y += 22;
  };
  ensure(60);
  tableHead();
  d.lines.forEach((item, index) => {
    const itemWidth = columns[1]!.width - PAD * 2;
    const detailHeight = item.details.reduce((n, t) => n + paraHeight(t, itemWidth, { size: 7.4, bold: t.endsWith(':') }), 0);
    const pad = standard ? 3.6 : 3;
    const height = Math.max(22, paraHeight(item.title, itemWidth, { size: 8, bold: true }) + detailHeight + pad * 2);
    if (ensure(height)) tableHead();
    if (theme.zebra && index % 2 === 1) fill(LEFT, y, WIDTH, height, theme.zebra);
    let x = LEFT;
    for (const c of columns) {
      if (c.key === 'item') {
        let cy = para(item.title, x + PAD, y + pad, itemWidth, { size: 8, bold: true });
        for (const t of item.details) cy = para(t, x + PAD, cy, itemWidth, { size: 7.4, bold: t.endsWith(':') });
      } else {
        const value =
          c.key === 'qty' && !standard ? `${item.qty} ${item.unit}` : c.key === 'discount' ? item.discount || '—' : String(item[c.key as 'no' | 'hsn' | 'qty' | 'unit' | 'rate' | 'amount']);
        const small = textWidth(doc, value, style({ size: 7.8 })) > c.width - PAD * 2 ? 6.8 : 7.8;
        line(value, x + PAD, y + pad + 1, { size: small, align: c.right ? 'right' : 'left' }, c.width - PAD * 2);
      }
      x += c.width;
    }
    cellLines(y, height);
    y += height;
    if (standard) rule(y);
  });
  y += 8;

  // ------------------------------------------------------------------------------------------------ totals and words
  const totalsW = 215;
  const wordsW = WIDTH - totalsW - 18;
  const totalsH = d.totals.length * 15 + 38;
  const wordsH = 40 + paraHeight(d.amountInWords, wordsW);
  const taxH = standard && d.totalTax ? 22 + paraHeight(`Tax in words: ${d.taxInWords}`, WIDTH, { size: 7.8 }) : 0;
  ensure(Math.max(totalsH, wordsH) + taxH + 8);
  const top = y;
  let wy = line(`Total quantity: ${d.totalQuantity}`, LEFT, top + 2, { size: 8.6, bold: true });
  wy = line('Amount in words', LEFT, wy + 5, { size: 8.8, bold: true });
  wy = para(d.amountInWords, LEFT, wy + 1, wordsW);
  const tx = RIGHT - totalsW;
  let ty = top + 4;
  for (const t of d.totals) {
    line(t.label, tx + 8, ty, { size: 8.8 });
    line(t.value, tx + 8, ty, { size: 8.8, align: 'right' }, totalsW - 16);
    ty += 15;
  }
  ty += 3;
  if (standard) fill(tx, ty, totalsW, 26, theme.band);
  const grandInk = standard ? '#ffffff' : theme.ink;
  line('TOTAL (INR)', tx + 8, ty + 7, { size: 9.6, bold: true, color: grandInk });
  line(d.grandTotal, tx + 8, ty + 4, { size: 13, bold: true, color: grandInk, align: 'right' }, totalsW - 16);
  ty += 28;
  if (!standard) box(tx, top, totalsW, ty - top + 2);
  y = Math.max(wy, ty) + 8;
  if (standard && d.totalTax) {
    y = line(`Total tax: ${d.totalTax}`, LEFT, y, { size: 8.6, bold: true });
    y = para(`Tax in words: ${d.taxInWords}`, LEFT, y + 1, WIDTH, { size: 7.8 }) + 6;
  }
  if (!standard || !d.totalTax) {
    ensure(26);
    rule(y);
    y = line(`Tax amount in words: ${d.taxInWords}`, LEFT, y + 6, { size: 8.6, bold: true }) + 4;
  }

  // ------------------------------------------------------------------------------------------------ declaration and signature
  const signW = 220;
  const declW = WIDTH - signW - 18;
  // the declaration and the signature stay together: measure the taller of the two before placing them
  const signH = paraHeight(`For ${d.seller.name}`, signW, { size: 8, bold: true }) + 52 + (d.signatory ? 22 : 11);
  const declH = (d.declaration ? 28 + paraHeight(d.declaration, declW, { size: 7.8 }) : 0) + (d.notes ? 5 + paraHeight(`Notes: ${d.notes}`, declW, { size: 7.8 }) : 0);
  ensure(Math.max(signH, declH) + 8);
  rule(y);
  y += 6;
  let dy = y;
  if (d.declaration) {
    dy = line('Declaration', LEFT, dy, { size: 8, bold: true });
    dy = para(d.declaration, LEFT, dy + 1, declW, { size: 7.8 }) + 5;
  }
  if (d.reverseCharge) dy = line(`Tax payable on reverse charge: ${d.reverseCharge}`, LEFT, dy, { size: 7.8 }) + 5;
  if (d.notes) dy = para(`Notes: ${d.notes}`, LEFT, dy, declW, { size: 7.8 });
  const sx = RIGHT - signW;
  let sy = para(`For ${d.seller.name}`, sx, y, signW, { size: 8, bold: true, align: 'center' });
  if (d.signature) picture(d.signature, sx + 30, sy + 3, signW - 60, 46, true);
  sy += 52;
  if (d.signatory) sy = line(d.signatory, sx, sy, { size: 7.8, align: 'center' }, signW);
  sy = line('Authorised Signatory', sx, sy, { size: 7.8, align: 'center' }, signW);
  y = Math.max(dy, sy) + 6;

  // ------------------------------------------------------------------------------------------------ e-way bill page
  if (d.eway) {
    doc.addPage();
    y = 34;
    y = line('e-Way Bill details', LEFT, y, { size: 15, bold: true }) + 2;
    y = para(`As recorded in the ERP for invoice ${d.number}. The e-way bill itself is issued by the government portal.`, LEFT, y, WIDTH, { size: 8, color: theme.muted }) + 8;
    rule(y);
    for (const r of d.eway) {
      const h = Math.max(paraHeight(r.value, WIDTH - 150), step(r.label, 8.5)) + 8;
      if (ensure(h)) rule(y);
      line(r.label, LEFT + 4, y + 4, { bold: true });
      para(r.value, LEFT + 146, y + 4, WIDTH - 150);
      y += h;
      rule(y);
    }
  }

  // ------------------------------------------------------------------------------------------------ foot and stamp of every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    const fy = PAGE_H - 40;
    rule(fy - 6);
    line(d.generated, LEFT, fy, { size: 7, color: theme.muted });
    line(d.printedOn, LEFT, fy + 11, { size: 7, color: theme.muted });
    line(`E. & O.E.${range.count > 1 ? `  |  Page ${i + 1} of ${range.count}` : ''}`, LEFT, fy + 11, { size: 7, color: theme.muted, align: 'right' }, WIDTH);
    if (d.stamp) {
      const size = d.stamp.length > 12 ? 30 : 54;
      doc.save();
      doc.rotate(-28, { origin: [PAGE_W / 2, PAGE_H / 2] });
      doc.opacity(0.14);
      drawLine(doc, d.stamp, 0, PAGE_H / 2 - size / 2, { size, bold: true, color: '#c81e1e', width: PAGE_W, align: 'center' });
      doc.restore();
      doc.opacity(1);
    }
  }
  return finishPdf(doc);
}
