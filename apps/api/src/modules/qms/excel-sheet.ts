// An inspection sheet as the department's Excel form: header block, form fields, the bordered readings table with
// out-of-limit samples in red, the decision and the two sign-off boxes.
import ExcelJS from 'exceljs';
import { prisma } from '../../core/db/prisma';
import type { Caller } from '../records/service';
import type { Row } from '../procurement/core';
import type { HeaderField } from './logic';
import { S, getInspection } from './inspection-service';
import { block, brandHeader, brandOf, brandedSheet, factGrid, fitRow, formatNoFor, signOff } from './excel-brand';

const TITLE: Record<string, string> = {
  INCOMING: 'Incoming RM Sheet',
  IN_PROCESS: 'In-Process Inspection Report',
  PRE_DISPATCH: 'Pre-Dispatch Inspection Report (PDI)',
  ISIR: 'Supplier ISIR Report',
  WELDING: 'Welding Inspection Report',
  VT: 'Visual Test Report',
};
const LOT_LABEL: Record<string, string> = { INCOMING: 'Received Qty', ISIR: 'Parts Qty', PRE_DISPATCH: 'Produced / Dispatch Qty' };
/** older sheets keep their stored field names; they print with today's words */
const FIELD_LABEL: Record<string, string> = { machine: 'Instrument' };
const SIGN_FIELDS = new Set(['prepared_by', 'approved_by', 'in_charge', 'reviewed_by', 'priority']);

const qty = (v: unknown): string => (S(v) === '' ? '' : String(Number(S(v))));
const dmy = (v: unknown): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v instanceof Date ? v.toISOString() : S(v));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : S(v);
};
const isNumber = (v: string): boolean => v.trim() !== '' && Number.isFinite(Number(v));
const round = (n: number): string => String(Number(n.toFixed(4)));
const words = (v: unknown): string =>
  S(v)
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

function fieldValue(f: HeaderField, v: unknown, label: string | undefined): string {
  if (label) return label;
  if (Array.isArray(v))
    return v
      .map((line) => Object.values(line as Record<string, unknown>).map((x) => S(x)).filter(Boolean).join(' · '))
      .filter(Boolean)
      .join('\n');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return f.type === 'date' ? dmy(v) : S(v);
}

export async function inspectionWorkbook(caller: Caller, pageId: string, id: string, copy: string): Promise<Buffer> {
  const sheet = await getInspection(caller, pageId, id);
  const kind = S(sheet.kind);
  const snapshot = sheet.templateSnapshot as { headerFields?: HeaderField[]; rowConfig?: { formatNo?: string; readings?: number } };
  const header = (sheet.header ?? {}) as Record<string, unknown>;
  const labels = (sheet.headerLabels ?? {}) as Record<string, string>;
  const rows = (sheet.rows ?? []) as Row[];
  const readingsOf = (r: Row): string[] => ((r.readings as unknown[] | undefined) ?? []).map((v) => S(v));

  const used = Math.max(0, ...rows.map((r) => readingsOf(r).reduce((last, v, i) => (v.trim() ? i + 1 : last), 0)));
  const samples = Math.min(50, Math.max(used, 5));
  const columns = 8 + samples + 2;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sawant Group ERP';
  const ws = brandedSheet(wb, TITLE[kind] ?? 'Inspection Report');
  [5, 28, 14, 9, 9, 18, 12, 12, ...Array.from({ length: samples }, () => 10), 11, 10].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const unit = sheet.unitId ? await prisma.unit.findUnique({ where: { id: S(sheet.unitId) } }) : null;
  const formatNo = formatNoFor(kind, snapshot.rowConfig?.formatNo);
  let row = brandHeader(wb, ws, await brandOf(unit?.code ?? '-'), columns, TITLE[kind] ?? 'Inspection Report', {
    ...(formatNo ? { formatNo } : {}),
    docNo: S(sheet.number),
    docDate: dmy(sheet.docDate),
  });

  const facts = (snapshot.headerFields ?? [])
    .filter((f) => !SIGN_FIELDS.has(f.key))
    .map((f) => ({ label: FIELD_LABEL[f.key] ?? f.label, value: fieldValue(f, header[f.key], labels[f.key]) }));
  facts.push({ label: LOT_LABEL[kind] ?? 'Lot quantity', value: qty(sheet.lotQty) });
  row = factGrid(ws, row, columns, facts) + 1;

  [
    'Sr.',
    'Dimension / Parameter',
    'Specification',
    'Tol. (-)',
    'Tol. (+)',
    'Measuring Method',
    'Type',
    'Checkpoint',
    ...Array.from({ length: samples }, (_, i) => `Sample ${i + 1}`),
    'Actual (Avg)',
    'Status',
  ].forEach((label, i) => block(ws, row, i + 1, i + 1, label, { bold: true, shade: true, center: true }));
  row++;

  rows.forEach((r, n) => {
    const spec = S(r.spec);
    const lo = S(r.lsl);
    const hi = S(r.usl);
    // a sheet from before the tolerance columns has only its limits
    const derived = isNumber(spec);
    const minus = S(r.tolMinus) || (derived && isNumber(lo) ? round(Number(spec) - Number(lo)) : '');
    const plus = S(r.tolPlus) || (derived && isNumber(hi) ? round(Number(hi) - Number(spec)) : '');
    const limits = !derived && (lo || hi) ? ` (${lo || '-'} to ${hi || '-'})` : '';
    const readings = readingsOf(r);
    const nums = readings.filter(isNumber).map(Number);
    const numeric = S(r.rowType) !== 'ATTRIBUTE';
    const checkpoint = S(r.checkpoint);
    [
      String(n + 1),
      S(r.label),
      `${spec}${limits}`,
      minus ? `-${minus.replace(/^-/, '')}` : '',
      plus ? `+${plus.replace(/^\+/, '')}` : '',
      S(r.method),
      numeric ? 'Dimensional' : 'Visual',
      checkpoint === 'OTHER' ? 'Other' : checkpoint,
    ].forEach((v, i) => block(ws, row, i + 1, i + 1, v));
    for (let i = 0; i < samples; i++) {
      const v = readings[i] ?? '';
      const out = numeric && isNumber(v) && ((isNumber(lo) && Number(v) < Number(lo)) || (isNumber(hi) && Number(v) > Number(hi)));
      block(ws, row, 9 + i, 9 + i, v, { center: true, red: out, bold: out });
    }
    block(ws, row, columns - 1, columns - 1, numeric && nums.length ? round(nums.reduce((a, b) => a + b, 0) / nums.length) : '', { center: true });
    const status = S(r.rowStatus);
    block(ws, row, columns, columns, status === 'NOT_OK' ? 'NOT OK' : status === 'OK' ? 'OK' : '', { center: true, red: status === 'NOT_OK' });
    fitRow(ws, row, S(r.label), 28);
    row++;
  });

  const resultWords: Record<string, string> = {
    ACCEPTED: kind === 'ISIR' ? 'Pass' : 'Accepted',
    CONDITIONAL: 'Conditionally Accepted',
    DEVIATION: 'Accepted Under Deviation',
    REJECTED: kind === 'ISIR' ? 'Fail' : 'Rejected',
  };
  const outcome = [
    { label: 'Result', value: resultWords[S(sheet.result)] ?? words(sheet.result) },
    { label: 'Decision', value: words(sheet.decision) },
    { label: 'Accepted Qty', value: qty(sheet.acceptedQty) },
    { label: 'Rejected Qty', value: qty(sheet.rejectedQty) },
    { label: 'Remark', value: S(sheet.resultNote) },
    { label: 'Decision note', value: S(sheet.decisionNote) },
  ];
  row = factGrid(ws, row + 1, columns, outcome) + 1;
  row = signOff(ws, row, columns, [
    { label: 'Prepared by', name: S(header.prepared_by) },
    { label: 'Approved by', name: S(header.approved_by) },
  ]);
  block(ws, row, 1, columns, copy, { border: false });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
