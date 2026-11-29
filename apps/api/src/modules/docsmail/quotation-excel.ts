// The customers' own Excel formats for a quotation (Sandvik, Atlas, Wirtgen): a summary sheet filled from the
// quotation and a ZBC (zero based costing) sheet with one calculation row per quoted part. The blank workbooks in
// assets/quotation-templates keep the client's headings and styles; the formulas below are those of the client's rows.
//
// The price on the summary sheet is the quoted price. When somebody types the raw material rate of a part on the ZBC
// sheet, that part's summary price follows the ZBC calculation instead. Our cost and margin from the ERP are not
// written. The caller has already checked that the person may see this quotation.
import { existsSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { prisma } from '../../core/db/prisma';
import { Errors } from '../../core/http/errors';
import { query } from '../procurement/core';
import { N, S, issuerOf, one } from './invoice/data';

export const QUOTATION_TEMPLATES = ['sandvik', 'atlas', 'wirtgen'] as const;
export type QuotationTemplate = (typeof QUOTATION_TEMPLATES)[number];

const SOURCE_DIR = path.resolve(__dirname, '..', '..', '..', 'assets', 'quotation-templates');
const TEMPLATE_DIR = existsSync(SOURCE_DIR) ? SOURCE_DIR : path.resolve(__dirname, '..', '..', 'assets', 'quotation-templates');

export interface QuotedPart {
  no: number;
  code: string;
  name: string;
  category: string;
  /** kg per piece from Item Master, when it is filled there */
  weight: number | null;
  qty: number;
  /** price of one piece after discount, before tax */
  price: number;
}

/** A cell of a model row: a fixed value, or a formula in which # stands for the row number. */
type Cells = Record<string, string | number | null>;
const formulaRow = (cells: Cells, row: number): Record<string, ExcelJS.CellValue> =>
  Object.fromEntries(
    Object.entries(cells).map(([col, v]) => [col, typeof v === 'string' && v.startsWith('=') ? { formula: v.slice(1).replace(/#/g, String(row)) } : v]),
  );

/** the weight typed in Item Master, else the weight of a steel plate from its dimensions (zero until they are typed) */
const netWeight = (p: QuotedPart, fromSize: string): string | number => (p.weight ?? `=${fromSize}`);

interface Layout {
  fileName: string;
  /** first data row of the two sheets */
  summaryRow: number;
  zbcRow: number;
  /** column of the raw material rate and of the finished cost on the ZBC sheet */
  rateColumn: string;
  costColumn: string;
  zbc: (p: QuotedPart) => Cells;
  summary: (p: QuotedPart, price: ExcelJS.CellValue) => Record<string, ExcelJS.CellValue>;
  moneyColumns: string[];
  head: (h: Head) => Record<string, string>;
}

interface Head {
  company: string;
  customer: string;
  number: string;
  /** dd-mm-yyyy */
  date: string;
  project: string;
}

export const LAYOUTS: Record<QuotationTemplate, Layout> = {
  sandvik: {
    fileName: 'Quotation Format_Sandvik',
    summaryRow: 3,
    zbcRow: 8,
    rateColumn: 'V',
    costColumn: 'BW',
    head: (h) => ({ A2: h.company, C3: h.customer, G4: `DATE : ${h.date.replace(/-/g, '/')}`, E5: h.project }),
    zbc: (p) => ({
      A: p.no, F: p.code, G: p.name, N: 10, O: '=L#+N#', P: '=M#+N#', R: 1,
      S: netWeight(p, 'L#*M#*Q#*7.85/1000000*R#'), T: '=S#*10%', U: '=S#+T#', W: '=V#*U#', X: 32, Y: '=X#*T#', Z: '=W#-Y#',
      AA: '=(O#+P#)*2', AB: '=AA#*Q#*R#', AC: 0.008, AD: '=AB#*AC#', AE: 0, AF: '=Q#', AG: '=AF#*AE#*R#', AH: '=AD#+AG#',
      AI: 10, AJ: 0, AK: '=AJ#*AI#', AL: 15, AM: 0, AN: '=AL#*AM#', AO: 0, AP: 0, AQ: '=AO#*AP#', AR: 0, AS: 0, AT: '=AR#*AS#',
      AU: 0, AV: 0, AW: '=AV#*AU#', AX: 0, AY: 0, AZ: '=AY#*AX#', BA: 0, BB: 0, BC: '=BA#*BB#', BD: 0, BE: '=BD#*28',
      BF: '=S#', BG: 35, BH: 0, BI: '=BG#*BF#', BJ: '=BI#+BH#+BE#+BC#+AZ#+AW#+AT#+AQ#+AN#+AK#+AH#', BK: '=Z#', BL: '=BJ#+BK#',
      BM: '=BJ#*10%', BN: '=BK#*12%', BO: '=BN#+BM#+BL#', BP: '=BK#*1%', BQ: '=BL#*1%', BR: '=BL#*3%', BU: '=BO#*4%',
      BV: '=BL#*5%', BW: '=BO#+BP#+BQ#+BR#+BS#+BV#+BT#+BU#',
    }),
    summary: (p, price) => ({ A: p.no, B: p.code, C: p.name, D: p.category, E: p.weight, F: p.qty, G: null, H: price, I: null }),
    moneyColumns: ['H', 'I'],
  },
  atlas: {
    fileName: 'Quotation Format_Atlas',
    summaryRow: 2,
    zbcRow: 7,
    rateColumn: 'T',
    costColumn: 'BP',
    head: (h) => ({ A2: h.company, F3: h.customer, F4: h.number, H4: `DATE : ${h.date.replace(/-/g, '.')}`, F5: h.project }),
    zbc: (p) => ({
      A: p.no, G: `Pos ${p.no}`, H: [p.code, p.name].filter(Boolean).join(' - '), L: 0, M: '=J#+L#', N: '=K#+L#', P: 1,
      Q: netWeight(p, 'M#*N#*O#*P#*7.85/1000000'), R: '=Q#*5%', S: '=Q#+R#', U: '=S#*T#', V: 30, W: '=R#*V#', X: '=U#-W#',
      Y: 0, Z: '=Y#*O#*P#', AA: 0.004, AB: '=Z#*AA#', AC: 0, AD: '=O#', AE: '=AC#*AD#*P#', AF: '=AB#+AE#',
      AG: 0, AH: 10, AI: '=(AG#*AH#)*P#', AJ: 0, AK: 15, AL: '=(AJ#*AK#)*P#', AM: 0, AN: 0, AO: 0, AP: 0, AQ: 0, AR: '=AP#*AQ#',
      AS: 0, AT: 3, AU: '=AS#*AT#', AV: '=Q#', AW: 5, AX: '=AV#*AW#', AY: 22, AZ: '=Q#*AY#', BA: '=Q#', BB: 20, BC: '=BA#*BB#',
      BD: '=AF#+AI#+AL#+AO#+AX#+AZ#+BC#+AU#', BE: '=X#', BF: '=AR#', BG: '=BD#+BE#+BF#', BH: '=BF#*7%', BI: '=BD#*7%',
      BJ: '=BG#*10/100', BK: '=BJ#+BI#+BG#+BH#', BL: '=BE#*1/100', BM: 0, BN: 0, BO: 0, BP: '=BO#+BN#+BM#+BL#+BK#',
    }),
    // the quoted price already holds overhead and profit, so both extra columns start at zero
    summary: (p, price) => ({ A: `A${p.no}`, B: p.code, C: p.name, D: price, E: p.qty, F: null, G: 0, H: 0, I: null }),
    moneyColumns: ['D', 'F', 'G', 'H', 'I'],
  },
  wirtgen: {
    fileName: 'Quotation Format_Wirtgen',
    summaryRow: 3,
    zbcRow: 7,
    rateColumn: 'W',
    costColumn: 'BK',
    head: (h) => ({ A2: h.company, C3: h.customer, G4: `DATE : ${h.date.replace(/-/g, '/')}`, E5: h.project }),
    zbc: (p) => ({
      A: p.no, F: p.code, G: p.name, O: 5, P: '=M#+O#', Q: '=N#+O#', S: 1,
      T: netWeight(p, 'M#*N#*R#*7.85/1000000*S#'), U: '=T#*20%', V: '=U#+T#', X: '=W#*V#', Y: 30, Z: '=Y#*U#', AA: '=X#-Z#',
      AB: '=(P#+Q#)*2', AC: '=AB#*R#*S#', AF: 0, AG: 0, AH: '=AG#*AF#', AI: 0, AJ: 0, AK: '=AI#*AJ#', AL: 0, AM: 0, AN: '=AM#*AL#',
      AO: 0, AP: 0, AQ: '=AP#*AO#', AR: 0, AS: 6, AT: '=AR#*AS#', AU: 0, AV: 0, AW: 240, AX: '=AV#*AW#', AY: '=T#', AZ: 35,
      BA: '=AZ#*AY#', BB: '=BA#+AX#+AT#+AQ#+AN#+AK#+AH#', BC: '=AA#', BD: '=BB#+BC#', BE: '=BB#*7%', BF: '=BD#*10%',
      BG: '=BF#+BE#+BD#', BH: '=BC#*1%', BI: '=BD#*1%', BJ: '=BD#*3%', BK: '=BG#+BH#+BI#+BJ#',
    }),
    summary: (p, price) => ({ C: p.no, D: p.code, E: p.name, F: price }),
    moneyColumns: ['F'],
  },
};

/** The workbook of one template, filled with the parts of a quotation. */
export async function fillTemplate(template: QuotationTemplate, head: Head, parts: QuotedPart[]): Promise<Buffer> {
  const layout = LAYOUTS[template];
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(TEMPLATE_DIR, `${template}.xlsx`));
  const summary = wb.getWorksheet('SUMMARY')!;
  const zbc = wb.getWorksheet('ZBC SHEET')!;

  for (const [at, value] of Object.entries(layout.head(head))) zbc.getCell(at).value = value;

  /** the style of each cell of a template row, to repeat it on every data row */
  const stylesOf = (ws: ExcelJS.Worksheet, row: number) => {
    const styles: Partial<ExcelJS.Style>[] = [];
    for (let c = 1; c <= ws.columnCount; c += 1) styles.push({ ...ws.getRow(row).getCell(c).style });
    return { styles, height: ws.getRow(row).height };
  };
  const put = (ws: ExcelJS.Worksheet, row: number, model: ReturnType<typeof stylesOf>, values: Record<string, ExcelJS.CellValue>) => {
    const r = ws.getRow(row);
    model.styles.forEach((style, i) => {
      r.getCell(i + 1).style = { ...style };
    });
    if (model.height) r.height = model.height;
    for (const [col, v] of Object.entries(values)) r.getCell(col).value = v;
  };

  const zbcModel = stylesOf(zbc, layout.zbcRow);
  const summaryModel = stylesOf(summary, layout.summaryRow);
  // the Atlas summary ends in a TOTAL line, styled in the row below its model row
  const totalModel = template === 'atlas' ? stylesOf(summary, layout.summaryRow + 1) : null;

  parts.forEach((p, i) => {
    const zr = layout.zbcRow + i;
    const sr = layout.summaryRow + i;
    put(zbc, zr, zbcModel, formulaRow(layout.zbc(p), zr));
    const price = {
      formula: `IF(N('ZBC SHEET'!${layout.rateColumn}${zr})>0,'ZBC SHEET'!${layout.costColumn}${zr},${p.price})`,
      result: p.price,
    } as ExcelJS.CellValue;
    const values = layout.summary(p, price);
    if (template === 'sandvik') {
      values.G = { formula: `E${sr}*F${sr}`, result: (p.weight ?? 0) * p.qty } as ExcelJS.CellValue;
      values.I = { formula: `H${sr}*F${sr}`, result: p.price * p.qty } as ExcelJS.CellValue;
    }
    if (template === 'atlas') {
      values.F = { formula: `D${sr}*E${sr}`, result: p.price * p.qty } as ExcelJS.CellValue;
      values.I = { formula: `F${sr}+G${sr}+H${sr}`, result: p.price * p.qty } as ExcelJS.CellValue;
    }
    put(summary, sr, summaryModel, values);
    for (const col of layout.moneyColumns) summary.getCell(`${col}${sr}`).numFmt = '#,##0.00';
  });

  const lastSummary = layout.summaryRow + parts.length - 1;
  const lastZbc = layout.zbcRow + parts.length - 1;
  if (totalModel) {
    const at = lastSummary + 1;
    const total = parts.reduce((n, p) => n + p.price * p.qty, 0);
    put(summary, at, totalModel, { H: 'TOTAL', I: { formula: `SUM(I${layout.summaryRow}:I${lastSummary})`, result: total } as ExcelJS.CellValue });
    summary.getCell(`I${at}`).numFmt = '#,##0.00';
    // the totals above the Atlas costing headings cover exactly the rows written
    zbc.getRow(5).eachCell((cell) => {
      const formula = (cell.value as { formula?: string } | null)?.formula;
      const m = formula ? /^SUM\(([A-Z]+)\d+:([A-Z]+)\d+\)$/.exec(formula) : null;
      if (m) cell.value = { formula: `SUM(${m[1]}${layout.zbcRow}:${m[2]}${lastZbc})` } as ExcelJS.CellValue;
    });
  }
  if (template === 'sandvik') summary.getCell('A1').value = `${head.company} - ZBC SUMMARY : ${head.number} (${parts.length} parts)`;

  // Excel works out every formula when the file is opened
  wb.calcProperties.fullCalcOnLoad = true;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function quotationWorkbook(quotationId: string, template: QuotationTemplate): Promise<{ buffer: Buffer; filename: string; number: string }> {
  const q = await one(`SELECT * FROM sales_quotations WHERE id = $1::uuid AND deleted_at IS NULL`, quotationId);
  if (!q) throw Errors.notFound('Quotation not found.');
  const [issuer, customer, project] = await Promise.all([
    issuerOf(S(q.unit_id)),
    one(`SELECT name, legal_name FROM customers WHERE id = $1::uuid`, S(q.customer_id)),
    q.project_id ? one(`SELECT code, name FROM projects WHERE id = $1::uuid`, S(q.project_id)) : undefined,
  ]);
  // unpaginated: the lines of one quotation
  const rows = await query(
    prisma,
    `SELECT l.*, i.code AS item_code, i.name AS item_name, i.part_number, i.category, i.unit_weight_kg
       FROM sales_quotation_lines l LEFT JOIN items i ON i.id = l.item_id
      WHERE l.quotation_id = $1::uuid ORDER BY l.line_no`,
    quotationId,
  );
  if (rows.length === 0) throw Errors.validation({ lines: 'This quotation has no lines to put in the format.' });
  const parts: QuotedPart[] = rows.map((l, i) => {
    const qty = N(l.qty);
    return {
      no: i + 1,
      code: S(l.part_no) || S(l.part_number) || S(l.item_code),
      // what was typed on the quotation line, else the name in Item Master
      name: S(l.description).split(/\r?\n|\s\|\s/)[0]?.trim() || S(l.item_name),
      category: S(l.category),
      weight: N(l.unit_weight_kg) > 0 ? N(l.unit_weight_kg) : null,
      qty,
      price: qty ? Math.round((N(l.taxable) / qty) * 1e6) / 1e6 : N(l.rate),
    };
  });
  const number = S(q.number) || 'Draft';
  const iso = (q.quote_date instanceof Date ? q.quote_date.toISOString() : S(q.quote_date)).slice(0, 10);
  const buffer = await fillTemplate(
    template,
    {
      company: issuer.seller.name,
      customer: S(customer?.legal_name) || S(customer?.name),
      number,
      date: iso.split('-').reverse().join('-'),
      project: S(project?.name) || S(project?.code) || number,
    },
    parts,
  );
  return { buffer, filename: `${LAYOUTS[template].fileName} - ${number.replace(/[^A-Za-z0-9]+/g, '-')}.xlsx`, number };
}
