// The production workbook in the client's own format: four sheets (Inward, outward, Rework, Board planning) filled from
// the job-work PO lines, the customer-challan rework register and the daily board. Quantities that are over (more
// received or sent than open) show as minus figures, as they would in a sheet kept by hand. The blank workbook in
// assets/production-sheets.xlsx keeps the client's headings, widths and colours; totals and balances are formulas so the
// sheet keeps adding up when somebody types in it. A sheet whose register the person may not export says so.
import { existsSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { prisma } from '../../core/db/prisma';
import { accessUserOf, can } from '../../core/rbac/access';
import { Errors } from '../../core/http/errors';
import { safeCell } from '../records/export';
import type { Caller } from '../records/service';
import { query, scopeSql, todayIst } from '../procurement/core';
import type { Row } from '../procurement/core';
import { issuerOf } from '../docsmail/invoice/data';
import { boardService } from './board-service';
import { dateOf, S } from './master-service';

const SOURCE = path.resolve(__dirname, '..', '..', '..', 'assets', 'production-sheets.xlsx');
const TEMPLATE = existsSync(SOURCE) ? SOURCE : path.resolve(__dirname, '..', '..', 'assets', 'production-sheets.xlsx');
const ALL = { page: 1, size: 5000 };

export interface JwSheetLine {
  poNo: string;
  lineNo: number;
  poType: string;
  part: string;
  description: string;
  openQty: number;
  poQty: number;
  uom: string;
  netPrice: number | null;
  poDate: string;
  deliveryDate: string;
  confirmationDate: string;
  receipts: { qty: number; challanNo: string; date: string }[];
  dispatches: { qty: number; date: string }[];
}
export interface ReworkSheetEntry {
  challanNo: string;
  challanDate: string;
  part: string;
  description: string;
  qty: number;
  remark: string;
  done: { challanNo: string; date: string; qty: number }[];
}
export interface BoardSheetRow {
  unitId: string;
  poNo: string;
  /** shown in the PO column of a row that has no PO number */
  itemName: string;
  deliveryDate: string;
  lineQty: number;
  unit2Qty: number;
  coatingQty: number;
  dispatchQty: number;
  ownerUnit2: string;
  ownerCoating: string;
  ownerDispatch: string;
  remark: string;
}
export interface ProductionData {
  company: string;
  /** yyyy-mm-dd of the board planning sheet */
  boardDate: string;
  /** null: the person may not export that register */
  jobWork: JwSheetLine[] | null;
  rework: ReworkSheetEntry[] | null;
  board: BoardSheetRow[] | null;
  /** said under the rows of a sheet: it holds only part of the register */
  notes?: { jobWork?: string; rework?: string; board?: string };
}

const NO_ACCESS = 'You do not have permission to export this register.';
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
/** a date cell, or nothing */
const day = (iso: string): Date | null => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null);
/** order and challan numbers made of digits stay numbers, as in the client's sheet; other text is made harmless */
const num = (text: string): ExcelJS.CellValue => (/^[1-9]\d{0,10}$/.test(text) ? Number(text) : text ? safeCell(text) : null);
const words = (text: string): ExcelJS.CellValue => (text ? safeCell(text) : null);
const formula = (f: string, result: number): ExcelJS.CellValue => ({ formula: f, result: round3(result) }) as ExcelJS.CellValue;

type Style = Partial<ExcelJS.Style>;
const THIN: Partial<ExcelJS.Border> = { style: 'thin' };
/** the look of a data cell the client's sample row left unstyled */
const PLAIN: Style = {
  font: { name: 'Calibri', size: 11 },
  border: { top: THIN, bottom: THIN, left: THIN, right: THIN },
  alignment: { horizontal: 'center' },
};
const copyStyle = (style: Style | undefined): Style => JSON.parse(JSON.stringify(style && Object.keys(style).length ? style : PLAIN)) as Style;

/**
 * Which keys can be looked up in a sheet: those that name exactly one record and hold no character Excel would read as
 * a wildcard. Excel treats "0244" and "244" as the same number, so they count as one key here too.
 */
function lookable<T>(records: T[], keyOf: (r: T) => string[]): (r: T) => boolean {
  const plain = (r: T): string =>
    keyOf(r)
      .map((x) => (/^\d+$/.test(x) ? String(Number(x)) : x.toLowerCase()))
      .join('\u0000');
  const seen = new Map<string, number>();
  for (const r of records) seen.set(plain(r), (seen.get(plain(r)) ?? 0) + 1);
  return (r) => seen.get(plain(r)) === 1 && !keyOf(r).some((x) => /[*?~]/.test(x));
}

/** The styles of the sheet's sample row, taken before any row is written over it. */
function modelOf(ws: ExcelJS.Worksheet, row: number, columns: number): Style[] {
  return Array.from({ length: columns }, (_, i) => {
    const style = ws.getRow(row).getCell(i + 1).style;
    return copyStyle(style?.border?.left ? style : undefined);
  });
}
function put(ws: ExcelJS.Worksheet, row: number, column: number, value: ExcelJS.CellValue, style: Style | undefined, isDate = false): void {
  const cell = ws.getRow(row).getCell(column);
  cell.style = copyStyle(style);
  if (isDate) cell.numFmt = 'mm-dd-yy';
  cell.value = value;
}
const letter = (ws: ExcelJS.Worksheet, column: number): string => ws.getColumn(column).letter;
function note(ws: ExcelJS.Worksheet, row: number, text: string): void {
  const cell = ws.getRow(row).getCell(1);
  cell.value = text;
  cell.alignment = { horizontal: 'left' };
}

/** the receipt columns of the client's sheet start at P and run in threes: quantity, challan number, challan date */
const FIRST_RECEIPT = 16;
const TEMPLATE_LAST_RECEIPT = 58;
const FIRST_DISPATCH = 18;
const TEMPLATE_LAST_DISPATCH = 45;

function fillInward(ws: ExcelJS.Worksheet, lines: JwSheetLine[]): void {
  const most = Math.max(0, ...lines.map((l) => l.receipts.length));
  const last = Math.max(TEMPLATE_LAST_RECEIPT, FIRST_RECEIPT - 1 + most * 3);
  // more receipts than the client's sheet has columns for: the heading repeats in the same look
  for (let c = TEMPLATE_LAST_RECEIPT + 1; c <= last; c += 1) {
    const like = FIRST_RECEIPT + ((c - FIRST_RECEIPT) % 3);
    const head = ws.getRow(1).getCell(c);
    head.style = copyStyle(ws.getRow(1).getCell(like).style);
    head.value = ws.getRow(1).getCell(like).value;
    ws.getColumn(c).width = ws.getColumn(like).width ?? 12;
  }
  const model = modelOf(ws, 2, TEMPLATE_LAST_RECEIPT);
  const style = (c: number): Style | undefined => model[c <= TEMPLATE_LAST_RECEIPT ? c - 1 : FIRST_RECEIPT - 1 + ((c - FIRST_RECEIPT) % 3)];
  const unique = lookable(lines, (l) => [`${l.poNo}/${l.lineNo}`]);
  lines.forEach((l, i) => {
    const r = i + 2;
    const received = l.receipts.reduce((n, x) => n + x.qty, 0);
    const sent = l.dispatches.reduce((n, x) => n + x.qty, 0);
    const quantities: string[] = [];
    for (let c = FIRST_RECEIPT; c <= last; c += 3) quantities.push(`${letter(ws, c)}${r}`);
    const total = quantities.length <= 200 ? `SUM(${quantities.join(',')})` : quantities.join('+');
    const values: ExcelJS.CellValue[] = [
      num(l.poNo), l.lineNo, words(l.poType), words(`${l.poNo}/${l.lineNo}`), words(l.part), words(l.description),
      l.openQty, l.poQty, words(l.uom), l.netPrice, day(l.poDate), day(l.deliveryDate),
      // still to be dispatched: looked up by PO line, so sorting either sheet does not mix the rows up; a PO line number
      // that two customers or plants share cannot be looked up, so its figure is written as it stands
      unique(l) ? formula(`G${r}-SUMIF(outward!$D:$D,D${r},outward!$Q:$Q)`, l.openQty - sent) : round3(l.openQty - sent),
      formula(`G${r}-O${r}`, l.openQty - received),
      formula(total, received),
    ];
    values.forEach((v, c) => put(ws, r, c + 1, v, style(c + 1), c === 10 || c === 11));
    for (let c = FIRST_RECEIPT; c <= last; c += 1) {
      const slot = c - FIRST_RECEIPT;
      const receipt = l.receipts[Math.floor(slot / 3)];
      const part = slot % 3;
      const value = !receipt ? null : part === 0 ? receipt.qty : part === 1 ? num(receipt.challanNo) : day(receipt.date);
      put(ws, r, c, value, style(c), part === 2);
    }
  });
}

/** every day of the month of `date`, with any other day something was dispatched, in order */
function dispatchDays(lines: JwSheetLine[], date: string): string[] {
  const [year = 0, month = 1] = date.split('-').map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ofMonth = Array.from({ length: days }, (_, i) => `${date.slice(0, 7)}-${String(i + 1).padStart(2, '0')}`);
  return [...new Set([...ofMonth, ...lines.flatMap((l) => l.dispatches.map((d) => d.date))])].sort();
}

function fillOutward(ws: ExcelJS.Worksheet, lines: JwSheetLine[], date: string): void {
  const dates = dispatchDays(lines, date);
  const model = modelOf(ws, 2, FIRST_DISPATCH);
  const head = copyStyle(ws.getRow(1).getCell(FIRST_DISPATCH).style);
  const width = ws.getColumn(FIRST_DISPATCH).width ?? 10;
  // one column per day, in place of the days typed into the sample: there is a column to type any day of the month into
  const last = FIRST_DISPATCH + dates.length - 1;
  // the sample row is styled further right than the last typed day; an empty row is not counted in ws.columnCount
  const styled = Math.max(ws.getRow(1).cellCount, ws.getRow(2).cellCount, TEMPLATE_LAST_DISPATCH);
  for (let c = FIRST_DISPATCH; c <= Math.max(last, styled); c += 1) {
    const cell = ws.getRow(1).getCell(c);
    const iso = dates[c - FIRST_DISPATCH];
    cell.style = iso ? copyStyle(head) : {};
    if (iso) {
      cell.numFmt = 'mm-dd-yy';
      ws.getColumn(c).width = width;
    }
    cell.value = iso ? day(iso) : null;
    // the sample row's boxes beyond the last day go too
    if (!iso) ws.getRow(2).getCell(c).style = {};
  }
  lines.forEach((l, i) => {
    const r = i + 2;
    const sent = l.dispatches.reduce((n, x) => n + x.qty, 0);
    const pending = round3(l.openQty - sent);
    // the day the last piece went out, once nothing is pending
    const final = sent > 0 && pending <= 0 ? ([...l.dispatches].map((d) => d.date).sort().pop() ?? '') : '';
    const values: ExcelJS.CellValue[] = [
      num(l.poNo), l.lineNo, words(l.poType), words(`${l.poNo}/${l.lineNo}`), words(l.part), words(l.description),
      l.openQty, l.poQty, l.netPrice, words(l.uom), day(l.poDate), day(final), day(l.deliveryDate),
      formula(`G${r}-Q${r}`, pending),
      formula(`N${r}*I${r}`, pending * (l.netPrice ?? 0)),
      day(l.confirmationDate),
      formula(`SUM(${letter(ws, FIRST_DISPATCH)}${r}:${letter(ws, last)}${r})`, sent),
    ];
    values.forEach((v, c) => put(ws, r, c + 1, v, model[c], [10, 11, 12, 15].includes(c)));
    dates.forEach((iso, k) => {
      const qty = l.dispatches.filter((d) => d.date === iso).reduce((n, d) => n + d.qty, 0);
      put(ws, r, FIRST_DISPATCH + k, qty ? round3(qty) : null, model[FIRST_DISPATCH - 1]);
    });
  });
}

function fillRework(ws: ExcelJS.Worksheet, entries: ReworkSheetEntry[]): void {
  const model = modelOf(ws, 2, 11);
  const unique = lookable(entries, (e) => [e.challanNo, e.part]);
  let r = 2;
  entries.forEach((e, i) => {
    const rows = Math.max(1, e.done.length);
    const done = e.done.reduce((n, d) => n + d.qty, 0);
    // the deliveries are looked up by challan and part, so one typed in later on a new row counts too. Where two
    // challans share them: a single delivery is worked out on its own row, several are written as they stand.
    const balance = (left: number): ExcelJS.CellValue => {
      if (unique(e)) return formula(`F${r}-SUMIFS($J:$J,$B:$B,B${r},$D:$D,D${r})`, left);
      return rows === 1 ? formula(`F${r}-J${r}`, left) : round3(left);
    };
    for (let k = 0; k < rows; k += 1) {
      const d = e.done[k];
      const first = k === 0;
      // the challan, date and part repeat on each further delivery, so a sorted or filtered sheet keeps them together
      const values: ExcelJS.CellValue[] = [
        first ? i + 1 : null,
        num(e.challanNo),
        day(e.challanDate),
        words(e.part),
        words(e.description),
        first ? e.qty : null,
        first ? balance(e.qty - done) : null,
        d ? num(d.challanNo) : null,
        d ? day(d.date) : null,
        d ? d.qty : null,
        first ? words(e.remark || (round3(e.qty - done) <= 0 ? 'REWORK DONE' : '')) : null,
      ];
      values.forEach((v, c) => put(ws, r + k, c + 1, v, model[c], c === 2 || c === 8));
    }
    r += rows;
  });
}

/** "4/1373": on how many board lines of the order a stage has a quantity, and their sum; "-" when none */
const lineAndQty = (rows: BoardSheetRow[], key: 'lineQty' | 'unit2Qty' | 'coatingQty' | 'dispatchQty'): string => {
  const with_ = rows.filter((x) => x[key] > 0);
  return with_.length ? `${with_.length}/${round3(with_.reduce((n, x) => n + x[key], 0))}` : '-';
};
const distinct = (values: string[]): string => [...new Set(values.filter(Boolean))].join(', ');
const names = (values: string[]): string => distinct(values.map((v) => v.toUpperCase()));

function fillBoard(ws: ExcelJS.Worksheet, data: ProductionData): void {
  const rows = data.board ?? [];
  const [y = '', m = '', d = ''] = data.boardDate.split('-');
  ws.getCell('A1').value = `DATE :${d}/${m}/${y.slice(2)}          ${data.company}`;
  // the client's headings carry the name of the person who looks after each stage
  const owners: [string, string, string][] = [
    ['E2', 'U2/QTY', names(rows.map((x) => x.ownerUnit2))],
    ['F2', 'COATING/QTY', names(rows.map((x) => x.ownerCoating))],
    ['G2', 'DISPATCH/QTY', names(rows.map((x) => x.ownerDispatch))],
  ];
  for (const [at, label, who] of owners) if (who) ws.getCell(at).value = safeCell(`${label}\n${who}`);
  const model = modelOf(ws, 3, 8);
  const height = ws.getRow(3).height;
  const orders = new Map<string, BoardSheetRow[]>();
  // one line per customer PO of a plant; a row without a PO number stands on its own
  rows.forEach((x, i) => {
    const key = x.poNo ? `${x.unitId}|${x.poNo}` : `row ${i}`;
    orders.set(key, [...(orders.get(key) ?? []), x]);
  });
  [...orders.values()].forEach((list, i) => {
    const r = i + 3;
    const po = list[0]?.poNo || list[0]?.itemName || '';
    const delivery = list.map((x) => x.deliveryDate).filter(Boolean).sort()[0] ?? '';
    const values: ExcelJS.CellValue[] = [
      i + 1, words(po), day(delivery),
      lineAndQty(list, 'lineQty'), lineAndQty(list, 'unit2Qty'), lineAndQty(list, 'coatingQty'), lineAndQty(list, 'dispatchQty'),
      words(distinct(list.map((x) => x.remark))),
    ];
    values.forEach((v, c) => put(ws, r, c + 1, v, model[c], c === 2));
    if (height) ws.getRow(r).height = height;
  });
}

/** The client's workbook filled with these registers. */
export async function fillProductionWorkbook(data: ProductionData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(TEMPLATE);
  const inward = wb.getWorksheet('Inward')!;
  const outward = wb.getWorksheet('outward')!;
  const rework = wb.getWorksheet('Rework')!;
  const board = wb.getWorksheet('Board planning')!;

  fillInward(inward, data.jobWork ?? []);
  fillOutward(outward, data.jobWork ?? [], data.boardDate);
  fillRework(rework, data.rework ?? []);
  fillBoard(board, data);
  if (!data.jobWork) for (const ws of [inward, outward]) note(ws, 2, NO_ACCESS);
  if (!data.rework) note(rework, 2, NO_ACCESS);
  if (!data.board) note(board, 3, NO_ACCESS);
  else if (data.board.length === 0 && !data.notes?.board) note(board, 3, 'Nothing is entered on the daily board for this date.');
  // under the last row, with one empty row between
  const under = (ws: ExcelJS.Worksheet, rows: number, first: number, text: string | undefined) => {
    if (text) note(ws, rows ? first + rows + 1 : first, text);
  };
  for (const ws of [inward, outward]) under(ws, data.jobWork?.length ?? 0, 2, data.notes?.jobWork);
  under(rework, (data.rework ?? []).reduce((n, e) => n + Math.max(1, e.done.length), 0), 2, data.notes?.rework);
  under(board, data.board?.length ?? 0, 3, data.notes?.board);
  // Excel works out every formula when the file is opened
  wb.calcProperties.fullCalcOnLoad = true;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const optionalDate = (v: unknown): string => (v ? dateOf(v) : '');
const optionalNumber = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(S(v)));

/** What to say under a sheet when the person sees only their own records, or the register is longer than one file. */
async function partOf(caller: Caller, page: string, shown: number, total: number): Promise<string | undefined> {
  const said: string[] = [];
  if ((await scopeSql(caller, page)).sql.includes('created_by_id')) said.push('Only the records you entered yourself are listed.');
  if (total > shown) said.push(`Only ${shown} of ${total} records are listed.`);
  return said.length ? said.join(' ') : undefined;
}

async function jobWorkLines(caller: Caller): Promise<{ lines: JwSheetLine[]; note: string | undefined }> {
  const listed = await boardService.listJwLines(caller, 'mfg-orders', ALL);
  const rows = listed.rows;
  const note = await partOf(caller, 'mfg-orders', rows.length, listed.total);
  if (rows.length === 0) return { lines: [], note };
  const ids = rows.map((r) => S(r.id));
  // unpaginated: the entries of the PO lines listed above
  const moves = await query(
    prisma,
    `SELECT jw_line_id::text AS line_id, direction, move_date, qty::text AS qty, doc_no FROM mfg_jw_moves
      WHERE jw_line_id = ANY($1::uuid[]) AND status = 'Posted' ORDER BY move_date, created_at`,
    ids,
  );
  const itemIds = [...new Set(rows.map((r) => S(r.itemId)).filter(Boolean))];
  // unpaginated: the items named on those lines
  const items = itemIds.length ? await query(prisma, `SELECT id::text, name FROM items WHERE id = ANY($1::uuid[])`, itemIds) : [];
  const itemName = new Map(items.map((i) => [S(i.id), S(i.name)]));
  const byLine = new Map<string, Row[]>();
  for (const m of moves) byLine.set(S(m.line_id), [...(byLine.get(S(m.line_id)) ?? []), m]);
  const lines = rows.map((r) => {
    const own = byLine.get(S(r.id)) ?? [];
    const poQty = Number(S(r.poQty));
    return {
      poNo: S(r.customerPoNo),
      lineNo: Number(S(r.poLineNo)),
      poType: S(r.poType),
      part: S(r.part),
      description: S(r.description) || itemName.get(S(r.itemId)) || '',
      openQty: optionalNumber(r.poOpenQty) ?? poQty,
      poQty,
      uom: S(r.uom),
      netPrice: optionalNumber(r.netPrice),
      poDate: optionalDate(r.poDate),
      deliveryDate: optionalDate(r.deliveryDate),
      confirmationDate: optionalDate(r.confirmationDate),
      receipts: own.filter((m) => S(m.direction) === 'INWARD').map((m) => ({ qty: Number(S(m.qty)), challanNo: S(m.doc_no), date: dateOf(m.move_date) })),
      dispatches: own.filter((m) => S(m.direction) === 'OUTWARD').map((m) => ({ qty: Number(S(m.qty)), date: dateOf(m.move_date) })),
    };
  });
  return { lines, note };
}

async function reworkEntries(caller: Caller): Promise<{ entries: ReworkSheetEntry[]; note: string | undefined }> {
  const listed = await boardService.listChallanRework(caller, 'mfg-rework', ALL);
  // the register lists the newest challan first; the sheet is read from the oldest down
  const rows = [...listed.rows].reverse();
  const note = await partOf(caller, 'mfg-rework', rows.length, listed.total);
  if (rows.length === 0) return { entries: [], note };
  // unpaginated: the rework done on the challans listed above
  const done = await query(
    prisma,
    `SELECT rework_id::text, done_date, qty::text AS qty, done_challan_no FROM mfg_jw_rework_done
      WHERE rework_id = ANY($1::uuid[]) AND status = 'Posted' ORDER BY done_date, created_at`,
    rows.map((r) => S(r.id)),
  );
  const itemIds = [...new Set(rows.map((r) => S(r.itemId)).filter(Boolean))];
  // unpaginated: the items named on those challans
  const items = itemIds.length ? await query(prisma, `SELECT id::text, name FROM items WHERE id = ANY($1::uuid[])`, itemIds) : [];
  const itemName = new Map(items.map((i) => [S(i.id), S(i.name)]));
  const entries = rows.map((r) => ({
    challanNo: S(r.challanNo),
    challanDate: optionalDate(r.challanDate),
    part: S(r.part),
    description: S(r.description) || itemName.get(S(r.itemId)) || '',
    qty: Number(S(r.challanQty)),
    remark: S(r.remark),
    done: done
      .filter((d) => S(d.rework_id) === S(r.id))
      .map((d) => ({ challanNo: S(d.done_challan_no), date: dateOf(d.done_date), qty: Number(S(d.qty)) })),
  }));
  return { entries, note };
}

async function boardRows(caller: Caller, date: string): Promise<{ rows: BoardSheetRow[]; note: string | undefined }> {
  const listed = await boardService.listPlan(caller, 'mfg-plan', { ...ALL, from: date, to: date });
  const rows = listed.rows.map((r) => ({
    unitId: S(r.unitId),
    poNo: S(r.customerPoNo),
    itemName: S(r.itemName),
    deliveryDate: optionalDate(r.deliveryDate),
    lineQty: Number(S(r.lineQty) || '0'),
    unit2Qty: Number(S(r.unit2Qty) || '0'),
    coatingQty: Number(S(r.coatingQty) || '0'),
    dispatchQty: Number(S(r.dispatchQty) || '0'),
    ownerUnit2: S(r.ownerUnit2),
    ownerCoating: S(r.ownerCoating),
    ownerDispatch: S(r.ownerDispatch),
    remark: S(r.remark),
  }));
  return { rows, note: await partOf(caller, 'mfg-plan', rows.length, listed.total) };
}

/** The workbook for the person asking: each sheet holds what they may export, for the plants they work in. */
export async function productionWorkbook(caller: Caller, date?: string): Promise<{ buffer: Buffer; filename: string }> {
  const user = accessUserOf(caller.auth);
  const [orders, rework, plan] = await Promise.all(['mfg-orders', 'mfg-rework', 'mfg-plan'].map((page) => can(user, page, 'print')));
  if (!orders && !rework && !plan) throw Errors.forbidden();
  const boardDate = date ?? todayIst();
  const parsed = new Date(`${boardDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== boardDate) throw Errors.validation({ date: 'Use a valid date.' });
  // the same company name as on the printed documents
  const issuer = await issuerOf(caller.ctx.unitId ?? '00000000-0000-0000-0000-000000000000');
  const jobWork = orders ? await jobWorkLines(caller) : null;
  const reworked = rework ? await reworkEntries(caller) : null;
  const planned = plan ? await boardRows(caller, boardDate) : null;
  const buffer = await fillProductionWorkbook({
    company: issuer.seller.name,
    boardDate,
    jobWork: jobWork?.lines ?? null,
    rework: reworked?.entries ?? null,
    board: planned?.rows ?? null,
    notes: {
      ...(jobWork?.note ? { jobWork: jobWork.note } : {}),
      ...(reworked?.note ? { rework: reworked.note } : {}),
      ...(planned?.note ? { board: planned.note } : {}),
    },
  });
  return { buffer, filename: `Production-${boardDate.split('-').reverse().join('-')}` };
}
