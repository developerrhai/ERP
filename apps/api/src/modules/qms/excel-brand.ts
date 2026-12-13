// The Quality Excel layout: company logo, the plant's address block, the document format number and bordered tables.
// Excel is the department's working format, so a quality record downloads as a form and not as a column dump.
import ExcelJS from 'exceljs';
import { prisma } from '../../core/db/prisma';
import type { PrintDto } from '../../kit/print';
import { letterheadFor } from '../records/pdf';
import { safeCell } from '../records/export';

export const isQualityDoc = (pageId: string): boolean => pageId.startsWith('qms-') || pageId === 'quality-certificate';

/** The company's number for its Dimensional Inspection Report. */
const DIMENSIONAL_FORMAT_NO = 'SAI/QA/F/14';

const THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
};
const SHADE: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EBF3' } };

export interface Brand {
  company: string;
  plant: string;
  address: string;
  contact: string;
  logo: Buffer | null;
}

export async function brandOf(unitCode: string): Promise<Brand> {
  const { lh, logo } = await letterheadFor();
  const unit = unitCode && unitCode !== '-' ? await prisma.unit.findUnique({ where: { code: unitCode } }) : null;
  const place = unit?.address
    ? [unit.address, unit.city, unit.state, unit.pincode].filter(Boolean).join(', ')
    : (lh.address ?? '');
  const gstin = unit?.gstin ?? lh.gstin;
  const phone = unit?.phone ?? lh.phone;
  const email = unit?.email ?? lh.email;
  return {
    company: lh.legalName || lh.companyName,
    plant: unit?.name ?? '',
    address: place,
    contact: [gstin ? `GSTIN: ${gstin}` : '', phone ? `Phone: ${phone}` : '', email ? `Email: ${email}` : ''].filter(Boolean).join('   '),
    logo,
  };
}

const imageType = (b: Buffer): 'png' | 'jpeg' | 'gif' | null => {
  if (b[0] === 0x89 && b[1] === 0x50) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (b[0] === 0x47 && b[1] === 0x49) return 'gif';
  return null;
};

/** Writes the merged, bordered block `row, from..to` with one value. */
export function block(
  ws: ExcelJS.Worksheet,
  row: number,
  from: number,
  to: number,
  value: string,
  opts: { bold?: boolean; size?: number; shade?: boolean; center?: boolean; red?: boolean; border?: boolean } = {},
): void {
  if (to > from) ws.mergeCells(row, from, row, to);
  const cell = ws.getCell(row, from);
  cell.value = safeCell(value);
  cell.font = { bold: opts.bold === true, size: opts.size ?? 10, ...(opts.red ? { color: { argb: 'FFC00000' } } : {}) };
  cell.alignment = { vertical: 'middle', wrapText: true, horizontal: opts.center ? 'center' : 'left' };
  for (let c = from; c <= to; c++) {
    if (opts.border !== false) ws.getCell(row, c).border = THIN;
    if (opts.shade) ws.getCell(row, c).fill = SHADE;
  }
}

/** A merged cell does not grow with its text, so the row height follows the longest value. */
export function fitRow(ws: ExcelJS.Worksheet, row: number, text: string, chars: number): void {
  const lines = text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / Math.max(chars, 1))), 0);
  if (lines > 1) ws.getRow(row).height = Math.min(lines * 14, 200);
}

/** A new landscape, one-page-wide sheet. */
export function brandedSheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  return wb.addWorksheet(name.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
  });
}

/** Logo, company and plant address, document number block and the title bar. Returns the next free row. */
export function brandHeader(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  brand: Brand,
  columns: number,
  title: string,
  meta: { formatNo?: string; docNo?: string; docDate?: string },
): number {
  const right = Math.max(columns - 1, 4);
  const textEnd = right - 1;
  const lines = [brand.company, brand.plant, brand.address, brand.contact];
  const labels = [
    meta.formatNo ? `Format No.: ${meta.formatNo}` : '',
    meta.docNo ? `Document No.: ${meta.docNo}` : '',
    meta.docDate ? `Date: ${meta.docDate}` : '',
    '',
  ];
  ws.mergeCells(1, 1, 4, 2);
  lines.forEach((text, i) => {
    block(ws, i + 1, 3, textEnd, text, { bold: i < 2, size: i === 0 ? 14 : 10, center: true, border: false });
    block(ws, i + 1, right, columns, labels[i] ?? '', { bold: i === 0 });
    ws.getRow(i + 1).height = i === 0 ? 22 : 17;
  });
  fitRow(ws, 3, brand.address, 80);
  const type = brand.logo ? imageType(brand.logo) : null;
  if (brand.logo && type) {
    const id = wb.addImage({ buffer: brand.logo as unknown as ExcelJS.Buffer, extension: type });
    ws.addImage(id, { tl: { col: 0.15, row: 0.15 }, ext: { width: 130, height: 64 }, editAs: 'oneCell' });
  }
  block(ws, 5, 1, columns, title.toUpperCase(), { bold: true, size: 13, center: true, shade: true });
  ws.getRow(5).height = 22;
  return 6;
}

/** Label / value pairs, two pairs to a row, across the whole width. */
export function factGrid(ws: ExcelJS.Worksheet, start: number, columns: number, facts: { label: string; value: string }[]): number {
  const half = Math.floor(columns / 2);
  let row = start;
  for (let i = 0; i < facts.length; i += 2) {
    [facts[i], facts[i + 1]].forEach((f, side) => {
      const from = side === 0 ? 1 : half + 1;
      const to = side === 0 ? half : columns;
      block(ws, row, from, from + 1, f?.label ?? '', { bold: true, shade: true });
      block(ws, row, from + 2, to, f?.value ?? '');
    });
    fitRow(ws, row, facts[i]?.value ?? '', 30);
    row++;
  }
  return row;
}

/** The two sign-off boxes. */
export function signOff(ws: ExcelJS.Worksheet, row: number, columns: number, signatures: { label: string; name?: string | undefined }[]): number {
  const width = Math.floor(columns / Math.max(signatures.length, 1));
  signatures.forEach((sig, i) => {
    const from = i * width + 1;
    const to = i === signatures.length - 1 ? columns : from + width - 1;
    block(ws, row, from, to, sig.label, { bold: true, shade: true, center: true });
    block(ws, row + 1, from, to, sig.name ?? '', { center: true });
  });
  ws.getRow(row + 1).height = 36;
  return row + 2;
}

export const formatNoFor = (kind: string, own: string | undefined): string | undefined =>
  own?.trim() || (kind === 'PRE_DISPATCH' || kind === 'ISIR' ? DIMENSIONAL_FORMAT_NO : undefined);

/** Any quality record other than an inspection sheet, from the same view-model the PDF and Word copies use. */
export async function qualityWorkbook(dto: PrintDto, copy: string, formatNo?: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sawant Group ERP';
  const ws = brandedSheet(wb, dto.title);
  const lineCols = dto.lines?.columns ?? [];
  const columns = Math.max(8, lineCols.length + 1);
  for (let c = 1; c <= columns; c++) ws.getColumn(c).width = 15;
  const brand = await brandOf(dto.unit.code);
  let row = brandHeader(wb, ws, brand, columns, dto.title, {
    ...(formatNo ? { formatNo } : {}),
    docNo: dto.docNo,
    docDate: dto.docDate,
  });
  row = factGrid(ws, row, columns, [...dto.parties.map((p) => ({ label: p.role, value: p.name })), ...dto.facts]);

  if (dto.lines && dto.lines.rows.length > 0) {
    row++;
    ['Sr.', ...lineCols.map((c) => c.label)].forEach((label, i) => block(ws, row, i + 1, i + 1, label, { bold: true, shade: true, center: true }));
    row++;
    dto.lines.rows.forEach((line, n) => {
      [String(n + 1), ...lineCols.map((c) => String(line[c.key] ?? ''))].forEach((v, i) => block(ws, row, i + 1, i + 1, v));
      row++;
    });
  }
  for (const section of dto.sections) {
    row++;
    if (section.title) block(ws, row++, 1, columns, section.title, { bold: true, shade: true });
    if (section.text) {
      block(ws, row, 1, columns, section.text);
      fitRow(ws, row++, section.text, columns * 14);
    }
    for (const r of section.rows ?? []) {
      block(ws, row, 1, 2, r.label, { bold: true });
      block(ws, row++, 3, columns, r.value);
    }
  }
  for (const t of dto.totals) {
    block(ws, row, 1, columns - 2, t.label, { bold: true });
    block(ws, row++, columns - 1, columns, t.value, { bold: true });
  }
  row = signOff(ws, row + 1, columns, dto.signatures);
  block(ws, row, 1, columns, copy, { border: false });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A register (the list on screen) under the same header. One plant chosen gives its address; "all plants" the company's. */
export async function registerWorkbook(title: string, columns: string[], rows: string[][], unitId: string | null): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sawant Group ERP';
  const ws = brandedSheet(wb, title);
  const width = Math.max(6, columns.length);
  for (let c = 1; c <= width; c++) ws.getColumn(c).width = 18;
  const unit = unitId ? await prisma.unit.findUnique({ where: { id: unitId } }) : null;
  const top = brandHeader(wb, ws, await brandOf(unit?.code ?? '-'), width, title, {});
  columns.forEach((label, i) => block(ws, top, i + 1, i + 1, label, { bold: true, shade: true, center: true }));
  rows.forEach((row, n) => columns.forEach((_, i) => block(ws, top + 1 + n, i + 1, i + 1, row[i] ?? '')));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
