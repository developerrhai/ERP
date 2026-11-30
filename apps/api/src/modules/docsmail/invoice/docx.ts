// The Word copy of the tax invoice, laid out like the HTML view and the PDF (A4, fixed column widths).
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import type { InvoiceDoc, InvoiceImage, InvoiceParty } from './model';

/** A4 in twips with 0.42" side margins */
const PAGE = { width: 11906, height: 16838, margin: 600 };
const WIDTH = PAGE.width - PAGE.margin * 2;

export async function invoiceWord(d: InvoiceDoc): Promise<Buffer> {
  // docx 8 is an ES module: loaded with a dynamic import() from this CommonJS build (same as the print service).
  const {
    AlignmentType, BorderStyle, Document, Footer, ImageRun, Packer, PageNumber, Paragraph, ShadingType, Tab, Table, TableCell, TableLayoutType, TableRow, TabStopType, TextRun, WidthType,
  } = (await import('docx')) as any;
  const standard = d.layout === 'STANDARD';
  const ink = standard ? '1B3448' : '111111';
  const ruleColor = standard ? 'DFE4E9' : 'BBBBBB';
  const muted = '5B6B7A';

  const run = (text: string, o: { size?: number; bold?: boolean; color?: string } = {}) =>
    new TextRun({ text, bold: o.bold === true, size: Math.round((o.size ?? 8.5) * 2), color: o.color ?? ink, font: 'Noto Sans' });
  const p = (text: string, o: { size?: number; bold?: boolean; color?: string; align?: 'left' | 'right' | 'center'; before?: number; after?: number } = {}) =>
    new Paragraph({
      alignment: o.align === 'right' ? AlignmentType.RIGHT : o.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
      // set a little closer than Word's default, so a normal invoice stays on one page
      spacing: { before: o.before ?? 0, after: o.after ?? 0, line: 226, lineRule: 'auto' },
      children: [run(text, o)],
    });
  const image = (img: InvoiceImage, maxW: number, maxH: number, align: 'left' | 'right' | 'center' = 'left') => {
    const scale = Math.min(maxW / img.width, maxH / img.height);
    return new Paragraph({
      alignment: align === 'right' ? AlignmentType.RIGHT : align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
      children: [new ImageRun({ data: img.data, transformation: { width: Math.round(img.width * scale), height: Math.round(img.height * scale) } })],
    });
  };

  const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const THIN = { style: BorderStyle.SINGLE, size: 4, color: ruleColor };
  type Borders = 'none' | 'box' | 'bottom' | 'top';
  const bordersOf = (kind: Borders) => ({
    top: kind === 'box' || kind === 'top' ? THIN : NONE,
    bottom: kind === 'box' || kind === 'bottom' ? THIN : NONE,
    left: kind === 'box' ? THIN : NONE,
    right: kind === 'box' ? THIN : NONE,
  });
  /** `pad` is the room above and below the text of the cell, in twips */
  const cell = (children: any[], width: number, o: { borders?: Borders; fill?: string; pad?: number } = {}) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      borders: bordersOf(o.borders ?? 'none'),
      margins: { top: o.pad ?? 30, bottom: o.pad ?? 30, left: 100, right: 100 },
      ...(o.fill ? { shading: { fill: o.fill, type: ShadingType.CLEAR, color: 'auto' } } : {}),
      children: children.length ? children : [p('')],
    });
  const table = (widths: number[], rows: any[]) =>
    new Table({
      width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      columnWidths: widths,
      layout: TableLayoutType.FIXED,
      borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
      rows,
    });
  const row = (cells: any[], o: { header?: boolean } = {}) => new TableRow({ children: cells, cantSplit: true, ...(o.header ? { tableHeader: true } : {}) });
  const gap = (size = 80) => new Paragraph({ spacing: { before: 0, after: size }, children: [] });
  const hr = () => new Paragraph({ border: { bottom: THIN }, spacing: { before: 0, after: 60, line: 120, lineRule: 'auto' }, children: [] });

  const s = d.seller;
  const einvoice = d.einvoice
    ? [p(`IRN: ${d.einvoice.irn}`, { size: 7.5 }), p([d.einvoice.ackNo ? `Ack. No.: ${d.einvoice.ackNo}` : '', d.einvoice.ackDate ? `Ack. Date: ${d.einvoice.ackDate}` : ''].filter(Boolean).join('   |   '), { size: 7.5 })]
    : [];
  const qr = d.einvoice?.qr ? [image(d.einvoice.qr, 118, 118, 'right')] : [];
  const partyCells = (title: string, x: InvoiceParty): any[] => [
    p(title, { size: 9, bold: true, after: 80 }),
    p(x.name, { bold: true }),
    ...x.address.map((a) => p(a)),
    ...(x.gstin ? [p(`GSTIN: ${x.gstin}`, { bold: true })] : []),
    p([x.state ? (standard ? `State: ${x.state}` : x.state) : '', x.stateCode ? `${standard ? 'Code' : 'State code'}: ${x.stateCode}` : '', x.vendorCode ? `Vendor code: ${x.vendorCode}` : ''].filter(Boolean).join(' | ')),
  ];
  const half = Math.floor(WIDTH / 2);
  const parties = () =>
    standard
      ? table([half, WIDTH - half], [row([cell(partyCells('BILL TO', d.buyer), half), cell(partyCells('SHIP TO', d.shipTo), WIDTH - half)])])
      : table([half - 120, 240, WIDTH - half - 120], [row([cell(partyCells('BILL TO', d.buyer), half - 120, { borders: 'box' }), cell([], 240), cell(partyCells('SHIP TO', d.shipTo), WIDTH - half - 120, { borders: 'box' })])]);
  const refRows = () => {
    const out: any[] = [];
    for (let i = 0; i < d.references.length; i += 2) {
      const a = d.references[i]!;
      const b = d.references[i + 1];
      out.push(row([cell([p(`${a.label}: ${a.value}`, { bold: standard && i === 0 })], half - 200), cell(b ? [p(`${b.label}: ${b.value}`)] : [], half - 200)]));
    }
    return out;
  };

  const body: any[] = [];
  const meta = [
    table([1700, 2600], [
      row([cell([p(d.numberLabel.toUpperCase(), { size: 7, color: muted })], 1700), cell([p(d.number, { size: d.number.length > 14 ? 10 : 12, bold: true })], 2600)]),
      row([cell([p(standard ? d.dateLabel.toUpperCase() : 'DATE', { size: 7, color: muted })], 1700), cell([p(d.date, { size: 10.5, bold: true })], 2600)]),
    ]),
  ];
  const titleCell = [p(d.title, { size: standard ? 23 : 20, bold: true }), ...(d.copy ? [p(d.copy, { size: 7.5, color: muted })] : [])];
  const stampPara = d.stamp ? [p(d.stamp, { size: 16, bold: true, color: 'C81E1E', align: 'center', after: 80 })] : [];
  if (standard) {
    body.push(...stampPara, table([WIDTH - 4500, 4500], [row([cell(titleCell, WIDTH - 4500), cell(meta, 4500)])]), hr());
    const sellerCells = [
      ...(d.logo ? [image(d.logo, 160, 46)] : []),
      p(s.name, { size: 14.5, bold: true, after: 60 }),
      ...s.address.map((a) => p(a)),
      p([s.gstin ? `GSTIN: ${s.gstin}` : '', s.pan ? `PAN: ${s.pan}` : ''].filter(Boolean).join('   |   '), { size: 9.5, bold: true, before: 40 }),
      p(`State: ${s.state}   |   State code: ${s.stateCode}`),
      ...(d.einvoice ? [p('E-INVOICE DETAILS', { size: 8, bold: true, before: 80 }), ...einvoice] : []),
    ];
    body.push(table([WIDTH - 2200, 2200], [row([cell(sellerCells, WIDTH - 2200), cell(qr, 2200)])]));
    if (d.exportStatement) body.push(p(d.exportStatement, { bold: true, before: 80 }));
    body.push(hr(), parties(), hr());
    if (d.references.length) body.push(table([half - 200, half - 200], refRows()));
  } else {
    if (d.logo) body.push(image(d.logo, 180, 48));
    body.push(
      ...stampPara,
      p(s.name, { size: 17.5, bold: true, after: 60 }),
      p(s.address.join(', '), { size: 8.2 }),
      p([s.gstin ? `GSTIN: ${s.gstin}` : '', s.pan ? `PAN: ${s.pan}` : '', `${s.state}, Code: ${s.stateCode}`].filter(Boolean).join('  |  '), { size: 8.2 }),
      p([s.email ? `Email: ${s.email}` : '', d.lut ? `LUT / Bond No.: ${d.lut.number}` : ''].filter(Boolean).join('  |  '), { size: 8.2 }),
      hr(),
      table([WIDTH - 4500, 4500], [row([cell(titleCell, WIDTH - 4500), cell(meta, 4500)])]),
      ...(d.exportStatement ? [p(d.exportStatement, { bold: true, before: 80, after: 120 })] : [gap(120)]),
    );
    const refCells = [
      p(d.einvoice ? 'E-INVOICE & ORDER REFERENCES' : d.kind === 'QUOTATION' ? 'QUOTATION REFERENCES' : 'ORDER REFERENCES', { bold: true, after: 60 }),
      ...einvoice,
      // two to a line, as on the client's copy
      ...d.references.flatMap((r, i) =>
        i % 2 ? [] : [p(d.references.slice(i, i + 2).map((x) => `${x.label}: ${x.value}`).join('   |   '), { size: 7.8, before: 40 })],
      ),
    ];
    body.push(
      qr.length
        ? table([WIDTH - 2200, 2200], [row([cell(refCells, WIDTH - 2200, { borders: 'box' }), cell(qr, 2200, { borders: 'box' })])])
        : table([WIDTH], [row([cell(refCells, WIDTH, { borders: 'box' })])]),
      gap(120),
      parties(),
    );
    if (d.lut)
      body.push(
        gap(120),
        table([half, WIDTH - half], [
          row([cell([p(`LUT / Bond No.: ${d.lut.number}`, { bold: true }), p(`Reference: ${d.lut.reference}`, { size: 7.8 })], half, { borders: 'box' }),
            cell([p(d.lut.period ? `Period: ${d.lut.period}` : '', { size: 7.8 }), p(d.lut.forgone ? `${d.lut.forgoneLabel}: ${d.lut.forgone}` : '', { size: 7.8 })], WIDTH - half, { borders: 'box' })]),
        ]),
      );
  }

  // ---- items
  const cols: { key: string; label: string; width: number; right?: boolean }[] = [
    { key: 'no', label: 'No.', width: 500 },
    { key: 'item', label: standard ? 'Item code / Description' : 'Description / Specifications', width: 0 },
    { key: 'hsn', label: 'HSN/SAC', width: 1150 },
    ...(standard ? [{ key: 'qty', label: 'Qty.', width: 700, right: true }, { key: 'unit', label: 'Unit', width: 650 }] : [{ key: 'qty', label: 'Quantity', width: 1150 }]),
    { key: 'rate', label: 'Rate (INR)', width: 1250, right: true },
    ...(d.hasDiscount ? [{ key: 'discount', label: 'Disc %', width: 700, right: true }] : []),
    { key: 'amount', label: 'Amount (INR)', width: 1500, right: true },
  ];
  cols[1]!.width = WIDTH - cols.reduce((n, c) => n + c.width, 0);
  const itemRows = d.lines.map((l, i) =>
    row(
      cols.map((c) => {
        const o = { pad: 85, borders: (standard ? 'bottom' : 'box') as Borders, ...(standard && i % 2 === 1 ? { fill: 'F5F7F9' } : {}) };
        if (c.key === 'item') return cell([p(l.title, { size: 8, bold: true }), ...l.details.map((t) => p(t, { size: 7.4, bold: t.endsWith(':') }))], c.width, o);
        const value = c.key === 'qty' && !standard ? `${l.qty} ${l.unit}` : c.key === 'discount' ? l.discount || '—' : String(l[c.key as 'no' | 'hsn' | 'qty' | 'unit' | 'rate' | 'amount']);
        return cell([p(value, { size: 7.8, align: c.right ? 'right' : 'left' })], c.width, o);
      }),
    ),
  );
  body.push(
    gap(40),
    table(cols.map((c) => c.width), [
      row(cols.map((c) => cell([p(c.label, { size: 7.8, bold: true, color: standard ? 'FFFFFF' : ink, align: c.right ? 'right' : 'left' })], c.width, { fill: standard ? ink : 'EFEFEF', borders: standard ? 'none' : 'box', pad: 115 })), { header: true }),
      ...itemRows,
    ]),
    gap(20),
  );

  // ---- totals and words
  const totalsW = 4300;
  const wordsW = WIDTH - totalsW;
  const totalRows = d.totals.map((t) => row([cell([p(t.label)], 2300, { pad: 55 }), cell([p(t.value, { align: 'right' })], totalsW - 200 - 2300, { pad: 55 })]));
  const grand = { fill: standard ? ink : undefined, color: standard ? 'FFFFFF' : ink };
  totalRows.push(
    row([
      cell([p('TOTAL (INR)', { size: 10, bold: true, color: grand.color, before: 40 })], 2300, grand.fill ? { fill: grand.fill, pad: 110 } : { borders: 'top', pad: 110 }),
      cell([p(d.grandTotal, { size: 13, bold: true, color: grand.color, align: 'right' })], totalsW - 200 - 2300, grand.fill ? { fill: grand.fill, pad: 110 } : { borders: 'top', pad: 110 }),
    ]),
  );
  const words = [
    p(`Total quantity: ${d.totalQuantity}`, { bold: true }),
    p('Amount in words', { size: 9, bold: true, before: 160 }),
    p(d.amountInWords),
  ];
  body.push(table([wordsW, totalsW], [row([cell(words, wordsW), cell([table([2300, totalsW - 200 - 2300], totalRows), p('')], totalsW, standard ? {} : { borders: 'box' })])]));
  if (standard && d.totalTax) body.push(p(`Total tax: ${d.totalTax}`, { bold: true, before: 100 }), p(`Tax in words: ${d.taxInWords}`, { size: 7.8, after: 40 }));
  if (!standard || !d.totalTax) body.push(hr(), p(`Tax amount in words: ${d.taxInWords}`, { bold: true }));

  // ---- declaration and signature
  const signCells = [
    p(`For ${s.name}`, { size: 8, bold: true, align: 'center' }),
    ...(d.signature ? [image(d.signature, 150, 74, 'center')] : [gap(900)]),
    ...(d.signatory ? [p(d.signatory, { size: 7.8, align: 'center' })] : []),
    p('Authorised Signatory', { size: 7.8, align: 'center' }),
  ];
  const decl = [
    ...(d.declaration ? [p('Declaration', { size: 8, bold: true }), p(d.declaration, { size: 7.8 })] : []),
    ...(d.reverseCharge ? [p(`Tax payable on reverse charge: ${d.reverseCharge}`, { size: 7.8, before: 80 })] : []),
    ...(d.notes ? [p(`Notes: ${d.notes}`, { size: 7.8, before: 80 })] : []),
  ];
  body.push(hr(), table([WIDTH - 4000, 4000], [row([cell(decl, WIDTH - 4000), cell(signCells, 4000)])]));

  if (d.eway) {
    body.push(
      new Paragraph({ pageBreakBefore: true, children: [run('e-Way Bill details', { size: 15, bold: true })] }),
      p(`As recorded in the ERP for invoice ${d.number}. The e-way bill itself is issued by the government portal.`, { size: 8, color: muted, after: 120 }),
      table([2800, WIDTH - 2800], d.eway.map((r) => row([cell([p(r.label, { bold: true })], 2800, { borders: 'bottom' }), cell([p(r.value)], WIDTH - 2800, { borders: 'bottom' })]))),
    );
  }

  // "E. & O.E." (and the page number of a longer invoice) stands at the right of the second line, as on the PDF
  const pages = d.eway !== null || !standard || d.lines.length > 10;
  const footRun = (children: any[]) => new TextRun({ children, size: 14, color: muted, font: 'Noto Sans' });
  const footer = new Footer({
    children: [
      p(d.generated, { size: 7, color: muted }),
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: WIDTH }],
        children: [
          footRun([d.printedOn, new Tab(), 'E. & O.E.']),
          ...(pages ? [footRun(['  |  Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES])] : []),
        ],
      }),
    ],
  });
  const doc = new Document({
    creator: d.seller.name,
    title: `${d.kind === 'QUOTATION' ? 'Quotation' : 'Tax Invoice'} ${d.number}`,
    sections: [
      {
        properties: { page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: 520, bottom: 640, left: PAGE.margin, right: PAGE.margin, footer: 300 } } },
        footers: { default: footer },
        children: body,
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
