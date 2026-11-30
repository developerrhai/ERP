// The Steelcase part-costing format of a quotation (the client's files PN22272 q5 and PN22273 q4): one sheet per quoted
// part, with the part's rows (the parts of its released bill of materials, or the part itself), the process costs, the
// management norms and the final selling price. The blank workbook keeps the client's layout, rates and colour list; the
// row formulas are those of the client's row 8.
//
// The "FINAL SELING PRIZE" stays blank until every row has its finished size (a bought-out row is marked BO in the
// MATERIAL column instead, and the bought-out cost is entered). "FINAL COST" at the top shows the quoted price until
// then and until YES is typed in the box to the right of the colour list (outside the client's layout), because the
// process quantities cannot be checked by a formula.
import ExcelJS from 'exceljs';
import type { BomPart, QuotedPart } from './quotation-excel';

export interface PartSheetHead {
  company: string;
  customer: string;
  /** dd-mm-yyyy */
  date: string;
}

/** the client's sheet has rows 8 to 15 for parts and its square-metre total on row 17 */
const FIRST_ROW = 8;
const LAST_ROW = 15;
const TOTAL_ROW = 17;
const COLUMNS = 62; // A to BJ

interface Snapshot {
  columns: { width: number | undefined; hidden: boolean }[];
  rows: { height: number | undefined; cells: { value: ExcelJS.CellValue; style: Partial<ExcelJS.Style> }[] }[];
  merges: string[];
  validation: ExcelJS.DataValidation | undefined;
  pageSetup: Partial<ExcelJS.PageSetup>;
}

const copy = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

function snapshot(ws: ExcelJS.Worksheet): Snapshot {
  return {
    columns: Array.from({ length: COLUMNS }, (_, i) => ({ width: ws.getColumn(i + 1).width, hidden: ws.getColumn(i + 1).hidden === true })),
    rows: Array.from({ length: TOTAL_ROW }, (_, i) => {
      const row = ws.getRow(i + 1);
      return {
        height: row.height,
        cells: Array.from({ length: COLUMNS }, (_, c) => {
          const cell = row.getCell(c + 1);
          // a cell inside a merged block reads as the block's own value: only the first cell keeps it
          const inside = cell.isMerged && cell.master.address !== cell.address;
          return { value: inside ? null : cell.value, style: copy(cell.style) };
        }),
      };
    }),
    merges: [...((ws.model as unknown as { merges?: string[] }).merges ?? [])],
    validation: copy(ws.getCell('AU4').dataValidation),
    pageSetup: { ...ws.pageSetup },
  };
}

/** A fresh copy of the blank sheet, with room for `extra` more part rows than the client's eight. */
function paint(ws: ExcelJS.Worksheet, s: Snapshot, extra: number): void {
  s.columns.forEach((c, i) => {
    const column = ws.getColumn(i + 1);
    if (c.width !== undefined) column.width = c.width;
    column.hidden = c.hidden;
  });
  const put = (at: number, from: number, values: boolean): void => {
    const source = s.rows[from - 1]!;
    const row = ws.getRow(at);
    if (source.height !== undefined) row.height = source.height;
    source.cells.forEach((cell, c) => {
      const target = row.getCell(c + 1);
      target.style = copy(cell.style);
      if (values && cell.value !== null && cell.value !== undefined) target.value = copy(cell.value);
    });
  };
  for (let r = 1; r < LAST_ROW; r += 1) put(r, r, true);
  if (extra === 0) put(LAST_ROW, LAST_ROW, true);
  else {
    // the added rows look like the rows in the middle; the bottom row of the block moves to the end
    put(LAST_ROW, LAST_ROW - 1, false);
    for (let r = LAST_ROW + 1; r < LAST_ROW + extra; r += 1) put(r, LAST_ROW - 1, false);
    put(LAST_ROW + extra, LAST_ROW, false);
    // the BH to BJ colour list keeps its own rows (3 to 13)
  }
  for (let r = LAST_ROW + 1; r <= TOTAL_ROW; r += 1) put(r + extra, r, true);
  for (const range of s.merges) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(range);
    if (!m) continue;
    const [, left, topText, right, bottomText] = m as unknown as [string, string, string, string, string];
    let top = Number(topText);
    let bottom = Number(bottomText);
    if (bottom === LAST_ROW) bottom += extra;
    if (top > LAST_ROW) {
      top += extra;
      bottom += extra;
    }
    // keeps each cell's own borders, as in the client's file
    (ws as unknown as { mergeCellsWithoutStyle: (r: string) => void }).mergeCellsWithoutStyle(`${left}${top}:${right}${bottom}`);
  }
  if (s.validation) ws.getCell('AU4').dataValidation = copy(s.validation);
  Object.assign(ws.pageSetup, s.pageSetup);
}

/** a sheet name Excel accepts, not used yet */
function sheetName(code: string, no: number, used: Set<string>): string {
  // cut to length first: an apostrophe or a space may not be left at either end
  const clean = (text: string, length: number): string => text.slice(0, length).replace(/^['\s]+|['\s]+$/g, '');
  let base = clean(code.replace(/[[\]:*?/\\]/g, '-').trim(), 31) || `Part ${no}`;
  // Excel keeps this name for itself
  if (base.toLowerCase() === 'history') base = `${base} ${no}`;
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i += 1) name = `${clean(base, 31 - String(i).length - 3)} (${i})`;
  used.add(name.toLowerCase());
  return name;
}

/** the parts at the bottom of a breakdown, each with the pieces needed for one of the quoted part */
const leaves = (list: BomPart[], times: number): BomPart[] =>
  list.flatMap((x) => (x.parts?.length ? leaves(x.parts, times * x.per) : [{ ...x, per: Math.round(times * x.per * 1000) / 1000 }]));

/** The formulas of one part row, as on the client's row 8; `r` is the row. */
function rowFormulas(r: number): Record<string, string> {
  // scrap and area are counted once for each piece used, which for one piece is the client's own figure
  return {
    J: `G${r}*H${r}*I${r}*0.785/100000`,
    K: `G${r}`,
    N: `K${r}*L${r}*M${r}*0.785/100000*D${r}`,
    O: `K${r}`,
    P: `L${r}+5`,
    Q: `M${r}+5`,
    R: `O${r}*P${r}*Q${r}*0.785/100000`,
    S: `H${r}/P${r}`,
    T: `I${r}/Q${r}`,
    U: `H${r}/Q${r}`,
    V: `I${r}/P${r}`,
    W: `MAX(INT(S${r})*INT(T${r}),INT(U${r})*INT(V${r}))`,
    // nothing to work out until the sizes are typed; a part larger than the sheet still shows as an error
    X: `IF(N${r}=0,0,J${r}/W${r})`,
    Y: `IF(N${r}=0,0,X${r}-N${r}/D${r})`,
    Z: `X${r}*$V$4*D${r}`,
    AA: `$X$4*Y${r}*D${r}`,
    AB: `Z${r}-AA${r}`,
    AC: `IF(O${r}>0,2*N${r}/(O${r}*7.85),0)`,
  };
}

function fill(ws: ExcelJS.Worksheet, head: PartSheetHead, part: QuotedPart, rows: BomPart[], extra: number): void {
  const [d = '', m = '', y = ''] = head.date.split('-');
  ws.getCell('A1').value = `CUSTOMER :- ${head.customer.toUpperCase()}`;
  ws.getCell('A3').value = `SUPPLIER :- ${head.company}`;
  ws.getCell('K2').value = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  ws.getCell('C4').value = part.code;
  ws.getCell('A5').value = `PART NAME :- ${part.name}`;

  const lastPart = FIRST_ROW + rows.length - 1;
  const lastRow = LAST_ROW + extra;
  const totalRow = TOTAL_ROW + extra;
  const set = (at: string, formula: string, result = 0): void => {
    ws.getCell(at).value = { formula, result } as ExcelJS.CellValue;
  };
  rows.forEach((row, i) => {
    const r = FIRST_ROW + i;
    ws.getCell(`A${r}`).value = i + 1;
    // a part without a bill of materials is its own row, tied to the part number above as in the client's file
    if (part.parts?.length) ws.getCell(`B${r}`).value = row.code;
    else set(`B${r}`, 'C4');
    ws.getCell(`C${r}`).value = row.name;
    ws.getCell(`D${r}`).value = row.per;
    ws.getCell(`E${r}`).value = row.bought ? 'BO' : null;
    // the standard sheet size the client cuts from
    ws.getCell(`H${r}`).value = ws.getCell(`H${FIRST_ROW}`).value;
    ws.getCell(`I${r}`).value = ws.getCell(`I${FIRST_ROW}`).value;
    for (const [col, f] of Object.entries(rowFormulas(r))) set(`${col}${r}`, f);
    if (r > FIRST_ROW) {
      // the process quantities are typed into these formulas, as on the first row
      for (const col of ['AE', 'AF', 'AG', 'AI']) set(`${col}${r}`, `$${col}$4*0`);
      set(`AH${r}`, `$AH$4*0*D${r}*G${r}`);
      ws.getCell(`AJ${r}`).value = 0;
      ws.getCell(`AK${r}`).value = 0;
      set(`AV${r}`, ['AE', 'AF', 'AG', 'AH', 'AI', 'AJ', 'AK'].map((c) => `${c}${r}`).join('+'));
    }
  });
  // the client's totals leave row 14 out; every part row is added here
  set(`AD${FIRST_ROW}`, `SUM(AB${FIRST_ROW}:AB${lastRow})`);
  set('AW4', `SUM(AV${FIRST_ROW}:AV${lastRow})`);
  set(`AC${totalRow}`, `SUM(AC${FIRST_ROW}:AC${lastRow})`);
  set(`AU${FIRST_ROW}`, `VLOOKUP($AU$4,$BH$3:$BJ$13,3,0)*AC${totalRow}`);

  const range = (col: string): string => `${col}${FIRST_ROW}:${col}${lastPart}`;
  const sized = ['G', 'L', 'M'].map((c) => `ISNUMBER(${range(c)})*(${range(c)}>0)`).join('*');
  const complete = `SUMPRODUCT(((${sized}+(${range('E')}="BO"))>0)*1)=${rows.length}`;
  const bought = `OR(COUNTIF(${range('E')},"BO")=0,N(AX4)>0)`;
  // the client's selling price, left blank while a size or the bought-out cost is missing
  ws.getCell('BF5').value = {
    formula: `IF(AND(${complete},${bought}),AY4+AZ5+BA5+BB5+BC5+BD5+BE5,"")`,
    result: '',
  } as ExcelJS.CellValue;
  confirmBox(ws);
  set('K4', `IF(AND(UPPER(TRIM(BL4))="YES",ISNUMBER(BF5)),BF5,${part.price})`, part.price);
}

/** The box where the person says the costing is ready to be the price: right of the client's columns (BL3 to BP5). */
function confirmBox(ws: ExcelJS.Worksheet): void {
  const merge = (r: string): void => (ws as unknown as { mergeCells: (range: string) => void }).mergeCells(r);
  const side = { style: 'thin' as const };
  const border = { top: side, bottom: side, left: side, right: side };
  merge('BL3:BP3');
  merge('BL4:BP5');
  const label = ws.getCell('BL3');
  label.value = 'TYPE YES BELOW TO USE THE COSTING AS FINAL COST';
  label.style = { font: { name: 'Calibri', size: 9, bold: true }, alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }, border };
  ws.getCell('BL4').style = {
    font: { name: 'Calibri', size: 14, bold: true },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } },
    alignment: { horizontal: 'center', vertical: 'middle' },
    border,
  };
}

/** The workbook of the part-costing format: one filled sheet for each quoted part. */
export async function fillPartSheets(templatePath: string, head: PartSheetHead, parts: QuotedPart[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(templatePath);
  const blank = wb.worksheets[0]!;
  const s = snapshot(blank);
  wb.removeWorksheet(blank.id);
  const used = new Set<string>();
  for (const part of parts) {
    const rows = part.parts?.length ? leaves(part.parts, 1) : [{ code: part.code, name: part.name, weight: part.weight, per: 1 }];
    const extra = Math.max(0, rows.length - (LAST_ROW - FIRST_ROW + 1));
    const ws = wb.addWorksheet(sheetName(part.code, part.no, used), { views: [{ state: 'normal' }] });
    paint(ws, s, extra);
    fill(ws, head, part, rows, extra);
  }
  // Excel works out every formula when the file is opened
  wb.calcProperties.fullCalcOnLoad = true;
  return Buffer.from(await wb.xlsx.writeBuffer());
}
