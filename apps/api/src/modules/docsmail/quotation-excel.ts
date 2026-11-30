// The customers' own Excel formats for a quotation. Sandvik, Atlas and Wirtgen: a summary sheet filled from the
// quotation and a ZBC (zero based costing) sheet with one calculation row per quoted part. Steelcase (two formats of the
// same layout): one costing sheet per quoted part, see quotation-part-sheet.ts. The blank workbooks in
// assets/quotation-templates keep the client's headings and styles; the formulas below are those of the client's rows.
//
// A quoted item with a released bill of materials is broken into its parts: on the Sandvik and Wirtgen formats a row
// for the item adds up the weight and cost of the part rows below it, and the Atlas format lists the parts and the
// summary adds their costs. The Sandvik format always shows that pair of rows, as the client's own sheet does.
//
// The price on the summary sheet is the quoted price. It follows the ZBC calculation only when every calculation row of
// the item is costed: a weight and a raw material rate, or (a bought part, or one with no weight) a hardware cost. A
// bought part is written like the client's hardware rows: no weight, the number of pieces under hardware. Our cost and
// margin from the ERP are not written. The caller has already checked that the person may see this quotation.
import { existsSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { prisma } from '../../core/db/prisma';
import { Errors } from '../../core/http/errors';
import { releasedBoms } from '../mfg/bom-service';
import type { BomIn } from '../mfg/calc';
import { query } from '../procurement/core';
import { N, S, issuerOf, one } from './invoice/data';
import { fillPartSheets } from './quotation-part-sheet';

export const QUOTATION_TEMPLATES = ['sandvik', 'atlas', 'wirtgen', 'steelcase-q4', 'steelcase-q5'] as const;
export type QuotationTemplate = (typeof QUOTATION_TEMPLATES)[number];
/** the formats with one sheet per quoted part, and their file names */
const PART_SHEETS = { 'steelcase-q4': 'Quotation Format_Steelcase q4', 'steelcase-q5': 'Quotation Format_Steelcase q5' } as const;
type SummaryTemplate = Exclude<QuotationTemplate, keyof typeof PART_SHEETS>;
const isPartSheet = (t: QuotationTemplate): t is keyof typeof PART_SHEETS => t in PART_SHEETS;

const SOURCE_DIR = path.resolve(__dirname, '..', '..', '..', 'assets', 'quotation-templates');
const BUILT_DIR = path.resolve(__dirname, '..', '..', 'assets', 'quotation-templates');
const templateFile = (name: string): string => {
  const source = path.join(SOURCE_DIR, `${name}.xlsx`);
  return existsSync(source) ? source : path.join(BUILT_DIR, `${name}.xlsx`);
};

/** A part inside a quoted item, from its bill of materials. */
export interface BomPart {
  code: string;
  name: string;
  /** kg per piece from Item Master, when it is filled there */
  weight: number | null;
  /** pieces in one of the parent */
  per: number;
  /** bought as it is (consumable, spare, packing or service item): nothing of it is cut from sheet */
  bought?: boolean;
  parts?: BomPart[];
}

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
  /** the parts of one piece, when the item has a released bill of materials */
  parts?: BomPart[];
}

/** What one row of the ZBC sheet is about. */
interface RowPart {
  /** serial number of the quoted item the row belongs to */
  no: number;
  /** position of the row on the sheet, from 1 */
  pos: number;
  /** true on the first row of a quoted item */
  top: boolean;
  code: string;
  name: string;
  weight: number | null;
  per: number;
  bought: boolean;
}

/** a column far to the right, hidden, that tells calculation rows from the item rows which add them up */
const MARK_COLUMN = 'CB';
const MADE = 1;
const BOUGHT = 2;

/** A cell of a model row: a fixed value, or a formula in which # stands for the row number. */
type Cells = Record<string, string | number | null>;
/** `words` are the columns holding a code or a name: written as they are, even when they begin with "=" */
const formulaRow = (cells: Cells, row: number, words: string[]): Record<string, ExcelJS.CellValue> =>
  Object.fromEntries(
    Object.entries(cells).map(([col, v]) => [
      col,
      typeof v === 'string' && v.startsWith('=') && !words.includes(col) ? { formula: v.slice(1).replace(/#/g, String(row)) } : v,
    ]),
  );

/** the weight typed in Item Master times the pieces, else the weight of a steel plate from its dimensions (zero until they are typed) */
const netWeight = (p: RowPart, qtyColumn: string, fromSize: string): string | number => {
  if (p.bought) return 0;
  if (p.weight === null) return `=${fromSize}`;
  return p.per === 1 ? p.weight : `=${p.weight}*${qtyColumn}#`;
};

/**
 * Is the costing of one item complete? Every one of its `count` calculation rows, between the rows `first` and `last`,
 * has a weight and a typed raw material rate; or a hardware cost, for a bought part or one without a weight. The mark
 * column leaves out the item rows between them. One range formula, so that an item of hundreds of parts stays within
 * Excel's formula length.
 */
function costedWhen(layout: { rateColumn: string; weightColumn: string; hardwareColumn: string }, first: number, last: number, count: number): string {
  const range = (column: string): string => `'ZBC SHEET'!${column}${first}:${column}${last}`;
  const rate = range(layout.rateColumn);
  const mark = range(MARK_COLUMN);
  const weight = range(layout.weightColumn);
  const material = `(${mark}>0)*ISNUMBER(${rate})*(${rate}>0)*(${weight}>0)`;
  const hardware = `(${range(layout.hardwareColumn)}>0)*((${mark}=${BOUGHT})+(${mark}=${MADE})*(${weight}=0))`;
  return `SUMPRODUCT(((${material}+${hardware})>0)*1)=${count}`;
}

/** The cells of one column in several rows, added together. */
const sumOf = (column: string, rows: number[]): string =>
  rows.length <= 200 ? `SUM(${rows.map((r) => `${column}${r}`).join(',')})` : `(${rows.map((r) => `${column}${r}`).join('+')})`;

interface Layout {
  fileName: string;
  /** first data row of the two sheets */
  summaryRow: number;
  zbcRow: number;
  /** column of the raw material rate and of the finished cost on the ZBC sheet */
  rateColumn: string;
  costColumn: string;
  zbc: (p: RowPart) => Cells;
  /** the row that adds up the rows of its parts; a format without it lists the parts only */
  parent?: (p: RowPart, children: number[]) => Cells;
  /** show the item's own row above a calculation row even when it has no bill of materials */
  alwaysParent?: boolean;
  weightColumn: string;
  /** the column of a row's hardware cost: what a bought part is costed with */
  hardwareColumn: string;
  /** the columns holding a part's code and name */
  words: string[];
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

export const LAYOUTS: Record<SummaryTemplate, Layout> = {
  sandvik: {
    fileName: 'Quotation Format_Sandvik',
    summaryRow: 3,
    zbcRow: 8,
    rateColumn: 'V',
    costColumn: 'BW',
    weightColumn: 'S',
    hardwareColumn: 'AW',
    words: ['F', 'G'],
    alwaysParent: true,
    // the client's highlighted item row: its own process costs, plus the weight and cost of the rows under it
    parent: (p, children) => ({
      A: p.top ? p.no : null, E: p.no, F: p.code, G: p.name, R: p.per,
      S: `=${sumOf('S', children)}${p.per === 1 ? '' : '*R#'}`, Z: 0, AH: 0,
      AI: 10, AJ: 0, AK: '=AJ#*AI#', AL: 15, AM: 0, AN: '=AL#*AM#', AO: 0, AP: 0, AQ: '=AO#*AP#', AR: 0, AS: 0, AT: '=AR#*AS#',
      AU: 0, AV: 0, AW: '=AV#*AU#', AX: 0, AY: 0, AZ: '=AY#*AX#', BA: 0, BB: 0, BC: '=BA#*BB#', BE: 0, BH: 0, BI: 0,
      BJ: '=BI#+BH#+BE#+BC#+AZ#+AW#+AT#+AQ#+AN#+AK#+AH#', BK: 0, BL: '=BJ#+BK#', BM: '=BJ#*10%', BN: '=BK#*12%',
      BO: '=BN#+BM#+BL#', BP: '=BK#*1%', BQ: '=BL#*1%', BR: '=BL#*3%', BU: '=BO#*4%', BV: '=BL#*5%',
      BW: `=BO#+BP#+BQ#+BR#+BS#+BV#+BT#+BU#+${sumOf('BW', children)}${p.per === 1 ? '' : '*R#'}`,
    }),
    head: (h) => ({ A2: h.company, C3: h.customer, G4: `DATE : ${h.date.replace(/-/g, '/')}`, E5: h.project }),
    zbc: (p) => ({
      A: p.top ? p.no : null, E: p.no, F: p.code, G: p.name, N: 10, O: '=L#+N#', P: '=M#+N#', R: p.per,
      S: netWeight(p, 'R', 'L#*M#*Q#*7.85/1000000*R#'), T: '=S#*10%', U: '=S#+T#', W: '=V#*U#', X: 32, Y: '=X#*T#', Z: '=W#-Y#',
      AA: '=(O#+P#)*2', AB: '=AA#*Q#*R#', AC: 0.008, AD: '=AB#*AC#', AE: 0, AF: '=Q#', AG: '=AF#*AE#*R#', AH: '=AD#+AG#',
      AI: 10, AJ: 0, AK: '=AJ#*AI#', AL: 15, AM: 0, AN: '=AL#*AM#', AO: 0, AP: 0, AQ: '=AO#*AP#', AR: 0, AS: 0, AT: '=AR#*AS#',
      AU: p.bought ? '=R#' : 0, AV: 0, AW: '=AV#*AU#', AX: 0, AY: 0, AZ: '=AY#*AX#', BA: 0, BB: 0, BC: '=BA#*BB#', BD: '=S#', BE: '=BD#*28',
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
    weightColumn: 'Q',
    hardwareColumn: 'AR',
    words: ['H'],
    head: (h) => ({ A2: h.company, F3: h.customer, F4: h.number, H4: `DATE : ${h.date.replace(/-/g, '.')}`, F5: h.project }),
    zbc: (p) => ({
      A: p.pos, G: `Pos ${p.pos}`, H: [p.code, p.name].filter(Boolean).join(' - '), L: 0, M: '=J#+L#', N: '=K#+L#', P: p.per,
      // 7.86 is the density the client's own sheet uses for plates
      Q: netWeight(p, 'P', 'M#*N#*O#*P#*7.86/1000000'), R: '=Q#*5%', S: '=Q#+R#', U: '=S#*T#', V: 30, W: '=R#*V#', X: '=U#-W#',
      Y: 0, Z: '=Y#*O#*P#', AA: 0.004, AB: '=Z#*AA#', AC: 0, AD: '=O#', AE: '=AC#*AD#*P#', AF: '=AB#+AE#',
      AG: 0, AH: 10, AI: '=(AG#*AH#)*P#', AJ: 0, AK: 15, AL: '=(AJ#*AK#)*P#', AM: 0, AN: 0, AO: 0, AP: p.bought ? '=P#' : 0, AQ: 0, AR: '=AP#*AQ#',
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
    weightColumn: 'T',
    hardwareColumn: 'AN',
    words: ['F', 'G'],
    parent: (p, children) => ({
      A: p.top ? p.no : null, F: p.code, G: p.name, S: p.per,
      T: `=${sumOf('T', children)}${p.per === 1 ? '' : '*S#'}`, AA: 0,
      AF: 0, AG: 0, AH: '=AG#*AF#', AI: 0, AJ: 0, AK: '=AI#*AJ#', AL: 0, AM: 0, AN: '=AM#*AL#', AO: 0, AP: 0, AQ: '=AP#*AO#',
      AR: 0, AS: 6, AT: '=AR#*AS#', AU: 0, AV: 0, AW: 240, AX: '=AV#*AW#', AY: 0, AZ: 35, BA: '=AZ#*AY#',
      BB: '=BA#+AX#+AT#+AQ#+AN#+AK#+AH#', BC: '=AA#', BD: '=BB#+BC#', BE: '=BB#*7%', BF: '=BD#*10%', BG: '=BF#+BE#+BD#',
      BH: '=BC#*1%', BI: '=BD#*1%', BJ: '=BD#*3%',
      BK: `=BG#+BH#+BI#+BJ#+${sumOf('BK', children)}${p.per === 1 ? '' : '*S#'}`,
    }),
    head: (h) => ({ A2: h.company, C3: h.customer, G4: `DATE : ${h.date.replace(/-/g, '/')}`, E5: h.project }),
    zbc: (p) => ({
      A: p.top ? p.no : null, F: p.code, G: p.name, O: 5, P: '=M#+O#', Q: '=N#+O#', S: p.per,
      T: netWeight(p, 'S', 'M#*N#*R#*7.85/1000000*S#'), U: '=T#*20%', V: '=U#+T#', X: '=W#*V#', Y: 30, Z: '=Y#*U#', AA: '=X#-Z#',
      AB: '=(P#+Q#)*2', AC: '=AB#*R#*S#', AF: 0, AG: 0, AH: '=AG#*AF#', AI: 0, AJ: 0, AK: '=AI#*AJ#', AL: p.bought ? '=S#' : 0, AM: 0, AN: '=AM#*AL#',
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
  if (isPartSheet(template)) return fillPartSheets(templateFile(template), head, parts);
  const layout = LAYOUTS[template];
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(templateFile(template));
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
  // the Sandvik template carries the client's highlighted item row in the row below its calculation row
  const parentModel =
    template === 'sandvik'
      ? stylesOf(zbc, layout.zbcRow + 1)
      : { ...zbcModel, styles: zbcModel.styles.map((st) => ({ ...st, font: { ...st.font, bold: true } })) };
  const summaryModel = stylesOf(summary, layout.summaryRow);
  // the Atlas summary ends in a TOTAL line, styled in the row below its model row
  const totalModel = template === 'atlas' ? stylesOf(summary, layout.summaryRow + 1) : null;

  let next = layout.zbcRow;
  /** the calculation rows (not the item rows) of the item being written */
  let calculated: number[] = [];
  /** writes the row of one part, and the rows of its parts under it; returns the number of its own row */
  const write = (part: BomPart, no: number, top: boolean): number => {
    const at = next;
    next += 1;
    const row: RowPart = {
      no, pos: at - layout.zbcRow + 1, top, code: part.code, name: part.name, weight: part.weight, per: part.per, bought: part.bought === true,
    };
    if (layout.parent && part.parts?.length) {
      const children = part.parts.map((child) => write(child, no, false));
      put(zbc, at, parentModel, formulaRow(layout.parent(row, children), at, layout.words));
    } else {
      calculated.push(at);
      put(zbc, at, zbcModel, formulaRow(layout.zbc(row), at, layout.words));
      zbc.getCell(`${MARK_COLUMN}${at}`).value = row.bought ? BOUGHT : MADE;
    }
    return at;
  };
  /** the parts at the bottom of a breakdown, each with the pieces needed for one of the quoted item */
  const leaves = (list: BomPart[], times: number): BomPart[] =>
    list.flatMap((x) => (x.parts?.length ? leaves(x.parts, times * x.per) : [{ ...x, per: Math.round(times * x.per * 1000) / 1000 }]));

  parts.forEach((p, i) => {
    const sr = layout.summaryRow + i;
    const first = next;
    calculated = [];
    const own: BomPart = { code: p.code, name: p.name, weight: p.weight, per: 1 };
    if (!layout.parent) {
      for (const part of p.parts?.length ? leaves(p.parts, 1) : [own]) write(part, p.no, next === first);
    } else if (p.parts?.length) write({ ...own, parts: p.parts }, p.no, true);
    else if (layout.alwaysParent) write({ ...own, parts: [own] }, p.no, true);
    else write(own, p.no, true);
    const last = next - 1;

    const cost = layout.costColumn;
    // an item row already holds the cost of its parts; a flat list of parts is added up here
    const costed = layout.parent || first === last ? `'ZBC SHEET'!${cost}${first}` : `SUM('ZBC SHEET'!${cost}${first}:${cost}${last})`;
    // something typed that cannot be calculated with leaves the quoted price standing
    const price = { formula: `IFERROR(IF(${costedWhen(layout, first, last, calculated.length)},${costed},${p.price}),${p.price})`, result: p.price } as ExcelJS.CellValue;
    const values = layout.summary(p, price);
    if (template === 'sandvik') {
      // no weight in Item Master: the summary shows what the costing sheet works out
      if (p.weight === null) values.E = { formula: `'ZBC SHEET'!${layout.weightColumn}${first}`, result: 0 } as ExcelJS.CellValue;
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

  zbc.getColumn(MARK_COLUMN).hidden = true;

  const lastSummary = layout.summaryRow + parts.length - 1;
  const lastZbc = next - 1;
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

const BOUGHT_TYPES = ['Consumable', 'Spare Part', 'Packing Material', 'Service'];

/** the most part rows, and the most levels, one workbook breaks its items into */
const MAX_PART_ROWS = 600;
const MAX_LEVELS = 8;
const tooLarge = () => {
  const why = `The bills of materials of this quotation are too large for this Excel format (more than ${MAX_PART_ROWS} parts or ${MAX_LEVELS} levels).`;
  // said as the message too: a download button shows only that
  return Errors.validation({ lines: why }, why);
};

/** The parts of each of these items from the released bills of materials of the unit, level by level. */
async function partsOf(unitId: string, itemIds: string[], date: string): Promise<Map<string, BomPart[]>> {
  const boms: Map<string, BomIn> = await releasedBoms(prisma, unitId);
  const used = (id: string) =>
    (boms.get(id)?.lines ?? []).filter((l) => (!l.effectiveFrom || l.effectiveFrom <= date) && (!l.effectiveTo || l.effectiveTo >= date));
  const wanted = new Set<string>();
  const walk = (id: string, seen: string[]): void => {
    if (seen.includes(id) || seen.length > MAX_LEVELS) return;
    for (const l of used(id)) {
      wanted.add(l.itemId);
      walk(l.itemId, [...seen, id]);
    }
  };
  for (const id of itemIds) walk(id, []);
  if (wanted.size === 0) return new Map();
  // unpaginated: the components of the bills of materials of one quotation
  const found = await query(prisma, `SELECT id::text, code, name, part_number, unit_weight_kg, item_type, base_uom FROM items WHERE id = ANY($1::uuid[])`, [...wanted]);
  const items = new Map(found.map((r) => [S(r.id), r]));
  let rows = 0;
  const build = (id: string, seen: string[]): BomPart[] => {
    if (seen.includes(id)) return [];
    if (seen.length >= MAX_LEVELS && used(id).length) throw tooLarge();
    const base = N(boms.get(id)?.baseQty) || 1;
    return used(id).flatMap((l) => {
      if (rows >= MAX_PART_ROWS) throw tooLarge();
      rows += 1;
      const item = items.get(l.itemId);
      const under = build(l.itemId, [...seen, id]);
      const quantity = Math.round(((N(l.qtyPerBase) * (N(l.conversionFactor) || 1)) / base) * 1000) / 1000;
      const bought = BOUGHT_TYPES.includes(S(item?.item_type));
      // material kept in kilograms: the quantity is the weight of one piece's worth, not a number of pieces (a bought
      // item keeps its quantity, which is what its price is multiplied by)
      const byWeight = !bought && !under.length && /^kgs?$/i.test(S(item?.base_uom));
      return [
        {
          code: S(item?.part_number) || S(item?.code),
          name: S(item?.name),
          weight: byWeight ? quantity : N(item?.unit_weight_kg) > 0 ? N(item?.unit_weight_kg) : null,
          per: byWeight ? 1 : quantity,
          ...(under.length ? { parts: under } : {}),
          ...(bought ? { bought: true } : {}),
        },
      ];
    });
  };
  return new Map(itemIds.map((id) => [id, build(id, [])]));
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
  const iso = (q.quote_date instanceof Date ? q.quote_date.toISOString() : S(q.quote_date)).slice(0, 10);
  const breakdown = await partsOf(S(q.unit_id), [...new Set(rows.map((l) => S(l.item_id)).filter(Boolean))], iso);
  const parts: QuotedPart[] = rows.map((l, i) => {
    const qty = N(l.qty);
    const under = breakdown.get(S(l.item_id)) ?? [];
    return {
      ...(under.length ? { parts: under } : {}),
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
  const fileName = isPartSheet(template) ? PART_SHEETS[template] : LAYOUTS[template].fileName;
  return { buffer, filename: `${fileName} - ${number.replace(/[^A-Za-z0-9]+/g, '-')}.xlsx`, number };
}
