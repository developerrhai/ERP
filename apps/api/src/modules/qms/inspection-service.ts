// Phase 12 inspection engine: one table pair for every inspection form (incoming, in-process, pre-dispatch, ISIR,
// welding, VT). The form is a template (data), a plan pre-fills the rows, readings are judged against the limits, the
// inspector submits and the in-charge takes the Usage Decision. A decision on a goods-receipt lot moves the stock out of
// Quality Inspection through the Phase 9 qcDecide (accepted -> Unrestricted, rejected -> Blocked).
import { prisma } from '../../core/db/prisma';
import type { Db } from '../../core/db/prisma';
import { AppError, Errors } from '../../core/http/errors';
import { NumberingService } from '../../core/numbering';
import { qcDecide } from '../procurement/grn-service';
import type { Caller } from '../records/service';
import {
  TX,
  audit,
  checkVersion,
  exec,
  fyOfCaller,
  insertRow,
  norm,
  query,
  scopeSql,
  todayIst,
} from '../procurement/core';
import type { Row } from '../procurement/core';
import { D } from '../inventory/money';
import { headerErrors, judgeRow, sheetResult, toleranceLimits } from './logic';
import type { CheckType, HeaderField, RowStatus, RowType } from './logic';
import { alertPeople, event, featureOn, qualityLeads, seniorsOfPlant, trail } from './common';

export const S = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  // Decimals and Dates have their own toString; only plain objects and arrays are JSON
  if (typeof v === 'object' && v.toString === Object.prototype.toString) return JSON.stringify(v);
  if (Array.isArray(v)) return JSON.stringify(v);
  return String(v as string);
};

export type Kind = 'INCOMING' | 'IN_PROCESS' | 'PRE_DISPATCH' | 'ISIR' | 'WELDING' | 'VT';
export const KINDS: Kind[] = ['INCOMING', 'IN_PROCESS', 'PRE_DISPATCH', 'ISIR', 'WELDING', 'VT'];
/** which menu page owns which form (permissions follow the page) */
export const PAGE_OF_KIND: Record<Kind, string> = {
  INCOMING: 'qms-incoming',
  IN_PROCESS: 'qms-process',
  PRE_DISPATCH: 'qms-final',
  WELDING: 'qms-final',
  VT: 'qms-final',
  ISIR: 'qms-supplier',
};
const SERIES_PREFIX: Record<Kind, string> = {
  INCOMING: 'IQC',
  IN_PROCESS: 'IPQC',
  PRE_DISPATCH: 'PDI',
  ISIR: 'ISIR',
  WELDING: 'WLD',
  VT: 'VT',
};
const PROCESS_NAME: Record<Kind, string> = {
  INCOMING: 'Incoming inspection',
  IN_PROCESS: 'In-process',
  PRE_DISPATCH: 'Pre-dispatch',
  ISIR: 'ISIR',
  WELDING: 'Welding',
  VT: 'Visual test',
};

export interface RowInput {
  label: string;
  spec?: string | null;
  method?: string | null;
  unit?: string | null;
  rowType?: RowType;
  lsl?: string | number | null;
  usl?: string | number | null;
  readings?: (string | number | null)[];
  extra?: Record<string, string>;
  remark?: string | null;
  /** STANDARD (default) or CONDITIONED: an out-of-limit conditioned checkpoint does not reject the sheet. */
  checkType?: CheckType | undefined;
  /** Tolerance below and above the specification, as typed; when given, lsl / usl are derived from them. */
  tolMinus?: string | null;
  tolPlus?: string | null;
  checkpoint?: Checkpoint | null | undefined;
}
export type Checkpoint = 'CTQ' | 'OTHER';
export type Result = 'ACCEPTED' | 'REJECTED' | 'CONDITIONAL' | 'DEVIATION';
export interface InspectionInput {
  kind: Kind;
  templateId?: string | undefined;
  planId?: string | undefined;
  docDate?: string | undefined;
  header?: Record<string, unknown> | undefined;
  rows?: RowInput[] | undefined;
  lotQty?: string | number | null | undefined;
  inspectorId?: string | undefined;
  /** Phase 13: the item and the source document of a production sheet (a header "part" is free text). */
  itemId?: string | undefined;
  sourceType?: string | undefined;
  sourceId?: string | undefined;
}

const num = (v: string | number | null | undefined): string | null =>
  v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim();

// ------------------------------------------------------------------------------------------------ templates and plans
export async function resolveTemplate(
  db: Db,
  kind: string,
  customerId: string | null,
  unitId: string | null,
  templateId?: string,
): Promise<Row> {
  if (templateId) {
    const t = (
      await query(
        db,
        `SELECT * FROM qms_templates WHERE id=$1::uuid AND kind=$2 AND status='ACTIVE'`,
        templateId,
        kind,
      )
    )[0];
    if (!t) throw Errors.validation({ templateId: 'Choose an active form template of this type.' });
    return t;
  }
  const t = (
    await query(
      db,
      `SELECT * FROM qms_templates WHERE kind=$1 AND status='ACTIVE'
         AND (customer_id IS NULL OR customer_id=$2::uuid) AND (unit_id IS NULL OR unit_id=$3::uuid)
       ORDER BY (customer_id IS NOT NULL) DESC, (unit_id IS NOT NULL) DESC LIMIT 1`,
      kind,
      customerId,
      unitId,
    )
  )[0];
  if (!t) throw Errors.conflict('There is no active form template for this inspection type.');
  return t;
}

interface PlanChar {
  name: string;
  spec?: string;
  method?: string;
  unit?: string;
  type?: RowType;
  lsl?: string | number | null;
  usl?: string | number | null;
  tolMinus?: string | null;
  tolPlus?: string | null;
  checkpoint?: Checkpoint | null;
}
async function pickPlan(
  db: Db,
  kind: string,
  itemId: string | null,
  customerId: string | null,
  planId?: string,
): Promise<Row | null> {
  if (planId) {
    const p = (
      await query(
        db,
        `SELECT * FROM qms_plans WHERE id=$1::uuid AND kind=$2 AND status='ACTIVE'`,
        planId,
        kind,
      )
    )[0];
    if (!p) throw Errors.validation({ planId: 'Choose an active inspection plan of this type.' });
    return p;
  }
  if (!itemId) return null;
  return (
    (
      await query(
        db,
        `SELECT * FROM qms_plans WHERE kind=$1 AND status='ACTIVE' AND item_id=$2::uuid AND (customer_id IS NULL OR customer_id=$3::uuid)
         ORDER BY (customer_id IS NOT NULL) DESC, created_at DESC LIMIT 1`,
        kind,
        itemId,
        customerId,
      )
    )[0] ?? null
  );
}
const planRows = (p: Row | null): RowInput[] =>
  ((p?.characteristics as PlanChar[] | undefined) ?? []).map((c) => ({
    label: c.name,
    spec: c.spec ?? null,
    method: c.method ?? null,
    unit: c.unit ?? null,
    rowType: c.type ?? 'NUMERIC',
    lsl: c.lsl ?? null,
    usl: c.usl ?? null,
    tolMinus: c.tolMinus ?? null,
    tolPlus: c.tolPlus ?? null,
    checkpoint: c.checkpoint ?? null,
    readings: [],
  }));

// ------------------------------------------------------------------------------------------------ rows
interface JudgedRow {
  rowNo: number;
  label: string;
  spec: string | null;
  method: string | null;
  unit: string | null;
  rowType: RowType;
  lsl: string | null;
  usl: string | null;
  readings: string[];
  extra: Record<string, string>;
  status: RowStatus;
  remark: string | null;
  checkType: CheckType;
  tolMinus: string | null;
  tolPlus: string | null;
  checkpoint: Checkpoint | null;
}
/** How many observations a row may hold: the form's columns, or the sample quantity of the sheet when that is more. */
export const MAX_SAMPLES = 50;
function samplesOf(configured: number | undefined, header: Record<string, unknown>): number {
  const sample = Math.floor(Number(S(header.sample_qty)));
  return Math.max(configured ?? 5, Number.isFinite(sample) ? Math.min(sample, MAX_SAMPLES) : 0, 1);
}
function judgeAll(rows: RowInput[], maxReadings: number): JudgedRow[] {
  const errs: Record<string, string> = {};
  const out = rows.map((r, i) => {
    const label = (r.label ?? '').trim();
    if (!label) errs[`rows.${i}.label`] = 'Name the characteristic.';
    const rowType: RowType = r.rowType === 'ATTRIBUTE' ? 'ATTRIBUTE' : 'NUMERIC';
    const tol = rowType === 'NUMERIC' ? toleranceLimits(r.spec ?? null, r.tolMinus ?? null, r.tolPlus ?? null) : null;
    if (tol?.error) errs[`rows.${i}.tolMinus`] = tol.error;
    // the tolerance decides the limits; a row without one (a sheet saved before, or limits from an old plan) keeps its own
    const lsl = tol ? tol.lsl : num(r.lsl);
    const usl = tol ? tol.usl : num(r.usl);
    if (rowType === 'NUMERIC') {
      for (const [k, v] of [
        ['lsl', lsl],
        ['usl', usl],
      ] as const)
        if (v !== null && !/^-?\d+(\.\d+)?$/.test(v)) errs[`rows.${i}.${k}`] = 'Enter a number.';
      if (
        lsl !== null &&
        usl !== null &&
        /^-?\d+(\.\d+)?$/.test(lsl) &&
        /^-?\d+(\.\d+)?$/.test(usl) &&
        D(lsl).gt(D(usl))
      )
        errs[`rows.${i}.lsl`] = 'The lower limit is above the upper limit.';
    }
    const readings = (r.readings ?? []).map((x) =>
      x === null || x === undefined ? '' : String(x).trim(),
    );
    if (readings.length > maxReadings)
      errs[`rows.${i}.readings`] = `At most ${maxReadings} readings per row.`;
    const j = judgeRow({ rowType, lsl, usl, readings });
    if (j.invalid[0]) errs[`rows.${i}.readings`] = j.invalid[0];
    return {
      rowNo: i + 1,
      label,
      spec: r.spec?.trim() || null,
      method: r.method?.trim() || null,
      unit: r.unit?.trim() || null,
      rowType,
      lsl,
      usl,
      readings,
      extra: r.extra ?? {},
      status: j.status,
      remark: r.remark?.trim() || null,
      checkType: r.checkType === 'CONDITIONED' ? ('CONDITIONED' as const) : ('STANDARD' as const),
      tolMinus: rowType === 'NUMERIC' ? r.tolMinus?.trim() || null : null,
      tolPlus: rowType === 'NUMERIC' ? r.tolPlus?.trim() || null : null,
      checkpoint: r.checkpoint ?? null,
    };
  });
  if (Object.keys(errs).length) throw Errors.validation(errs);
  return out;
}
/** A conditioned checkpoint can only be added while the switch is on. */
async function assertChecksAllowed(db: Db, rows: JudgedRow[]): Promise<void> {
  const i = rows.findIndex((r) => r.checkType === 'CONDITIONED');
  if (i >= 0 && !(await featureOn(db, 'CONDITIONED_CHECKS')))
    throw Errors.validation({ [`rows.${i}.checkType`]: 'Conditioned checkpoints are switched off in Template & Feature.' });
}
async function writeRows(tx: Db, id: string, rows: JudgedRow[]): Promise<void> {
  await exec(tx, `DELETE FROM qms_inspection_rows WHERE inspection_id=$1::uuid`, id);
  for (const r of rows)
    await insertRow(tx, 'qms_inspection_rows', {
      inspectionId: id,
      rowNo: r.rowNo,
      label: r.label,
      spec: r.spec,
      method: r.method,
      unit: r.unit,
      rowType: r.rowType,
      lsl: r.lsl,
      usl: r.usl,
      readings: JSON.stringify(r.readings),
      extra: JSON.stringify(r.extra),
      rowStatus: r.status,
      remark: r.remark,
      checkType: r.checkType,
      tolMinus: r.tolMinus,
      tolPlus: r.tolPlus,
      checkpoint: r.checkpoint,
    });
}

// ------------------------------------------------------------------------------------------------ header
/** the customer / supplier / item named in the header values (types customer, supplier, item) */
function refsOf(fields: HeaderField[], header: Record<string, unknown>) {
  const pick = (t: string): string | null => {
    const f = fields.find((x) => x.type === t);
    const v = f ? S(header[f.key]).trim() : '';
    return v === '' ? null : v;
  };
  return { customerId: pick('customer'), supplierId: pick('supplier'), itemId: pick('item') };
}
async function assertRefs(
  db: Db,
  ids: { customerId: string | null; supplierId: string | null; itemId: string | null },
) {
  const bad: Record<string, string> = {};
  const check = async (table: string, id: string | null, key: string, msg: string) => {
    if (id && !(await query(db, `SELECT 1 FROM ${table} WHERE id=$1::uuid`, id))[0]) bad[key] = msg;
  };
  await check('customers', ids.customerId, 'customer', 'This customer does not exist.');
  await check('suppliers', ids.supplierId, 'supplier', 'This supplier does not exist.');
  await check('items', ids.itemId, 'item', 'This item does not exist.');
  if (Object.keys(bad).length) throw Errors.validation(bad);
}
const fieldsOf = (t: Row): HeaderField[] => (t.header_fields as HeaderField[] | undefined) ?? [];
const rowCfg = (t: Row): { readings?: number } =>
  (t.row_config as { readings?: number } | undefined) ?? {};

// ------------------------------------------------------------------------------------------------ read
const SELECT = `SELECT t.*, i.name AS item_name, i.code AS item_code, c.name AS customer_name, s.name AS supplier_name,
    u.name AS inspector_name, d.name AS decided_by_name, (SELECT x.name FROM users x WHERE x.id=t.returned_by_id) AS returned_by_name
  FROM qms_inspections t
  LEFT JOIN items i ON i.id=t.item_id LEFT JOIN customers c ON c.id=t.customer_id LEFT JOIN suppliers s ON s.id=t.supplier_id
  LEFT JOIN users u ON u.id=t.inspector_id LEFT JOIN users d ON d.id=t.decided_by_id`;

export interface ListQuery {
  kind?: Kind | undefined;
  status?: string | undefined;
  q?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
  size: number;
}
/**
 * Inspection lots are raised by the system for whoever received or produced the goods, but it is the Quality department
 * that must work on them: its staff see every lot of the plant even when their role is limited to their own records.
 */
const inspectionScope = (caller: Caller, pageId: string) =>
  scopeSql(caller, pageId, 't', { sharedQueue: caller.auth.departments.includes('Quality') });

export async function listInspections(caller: Caller, pageId: string, q: ListQuery) {
  const sc = await inspectionScope(caller, pageId);
  const args = [...sc.args];
  const where = [sc.sql];
  const add = (sql: string, v: unknown) => {
    args.push(v);
    where.push(sql.replace('?', `$${args.length}`));
  };
  if (q.kind) add('t.kind = ?', q.kind);
  if (q.status) add('t.status = ?', q.status);
  if (q.from) add('t.doc_date >= ?::date', q.from);
  if (q.to) add('t.doc_date <= ?::date', q.to);
  if (q.q) {
    args.push(`%${q.q}%`);
    const n = `$${args.length}`;
    where.push(
      `(t.number ILIKE ${n} OR i.name ILIKE ${n} OR s.name ILIKE ${n} OR c.name ILIKE ${n} OR t.header::text ILIKE ${n})`,
    );
  }
  const w = where.join(' AND ');
  const total = Number(
    (
      await query(
        prisma,
        `SELECT count(*)::int AS n FROM qms_inspections t LEFT JOIN items i ON i.id=t.item_id LEFT JOIN customers c ON c.id=t.customer_id LEFT JOIN suppliers s ON s.id=t.supplier_id WHERE ${w}`,
        ...args,
      )
    )[0]!.n,
  );
  const rows = await query(
    prisma,
    `${SELECT} WHERE ${w} ORDER BY t.doc_date DESC, t.created_at DESC LIMIT ${q.size} OFFSET ${(q.page - 1) * q.size}`,
    ...args,
  );
  return { rows: rows.map((r) => slim(norm(r))), total };
}
function slim(r: Row): Row {
  const { templateSnapshot: _t, header: _h, ...rest } = r;
  void _t;
  void _h;
  return rest;
}

export async function getInspection(caller: Caller, pageId: string, id: string): Promise<Row> {
  const sc = await inspectionScope(caller, pageId);
  const r = (
    await query(
      prisma,
      `${SELECT} WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql}`,
      ...sc.args,
      id,
    )
  )[0];
  if (!r) throw Errors.notFound('Inspection not found.');
  const rows = await query(
    prisma,
    `SELECT * FROM qms_inspection_rows WHERE inspection_id=$1::uuid ORDER BY row_no`,
    id,
  );
  const out = norm(r);
  out.rows = rows.map((x) => norm(x));
  out.events = await trail('INSPECTION', id);
  out.headerLabels = await headerLabels(
    prisma,
    (r.template_snapshot as { headerFields: HeaderField[] }).headerFields,
    r.header as Record<string, unknown>,
  );
  if (S(out.sourceType) === 'GRN_LINE') {
    const g = (
      await query(
        prisma,
        `SELECT g.number AS grn_no, g.id::text AS grn_id, l.line_no, l.received_qty::text AS received_qty, l.uom, po.number AS po_no, g.vendor_invoice_ref AS invoice_no
           FROM goods_receipt_lines l JOIN goods_receipts g ON g.id=l.grn_id LEFT JOIN purchase_orders po ON po.id=g.po_id WHERE l.id=$1::uuid`,
        S(out.sourceId),
      )
    )[0];
    out.grn = g ? norm(g) : null;
  }
  return out;
}

/** display names for the item / customer / supplier / instrument values of a form, so the screen can show them */
export async function headerLabels(
  db: Db,
  fields: HeaderField[],
  values: Record<string, unknown>,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const table: Record<string, string> = {
    item: 'items',
    customer: 'customers',
    supplier: 'suppliers',
    instrument: 'qms_instruments',
  };
  for (const f of fields) {
    const t = f.type ? table[f.type] : undefined;
    const id = S(values[f.key]).trim();
    if (!t || !id || !/^[0-9a-f-]{36}$/i.test(id)) continue;
    const sql =
      f.type === 'instrument'
        ? `SELECT equipment_no AS code, name FROM qms_instruments WHERE id=$1::uuid`
        : f.type === 'item'
          ? `SELECT code, name || COALESCE(' · Part no ' || NULLIF(part_number,''), '') AS name FROM items WHERE id=$1::uuid`
          : `SELECT code, name FROM ${t} WHERE id=$1::uuid`;
    const r = (await query(db, sql, id))[0];
    if (r) out[f.key] = `${S(r.code)} · ${S(r.name)}`;
  }
  return out;
}

export async function kindOf(id: string): Promise<Kind> {
  const r = (
    await query(
      prisma,
      `SELECT kind FROM qms_inspections WHERE id=$1::uuid AND deleted_at IS NULL`,
      id,
    )
  )[0];
  if (!r) throw Errors.notFound('Inspection not found.');
  return S(r.kind) as Kind;
}

// ------------------------------------------------------------------------------------------------ create / update
async function number(tx: Db, kind: Kind, unitId: string, fyId: string): Promise<string> {
  return NumberingService.allocate(tx, {
    pageId: `qms:${kind}`,
    unitId,
    fyId,
    prefix: SERIES_PREFIX[kind],
  });
}

async function instrumentCheck(
  db: Db,
  fields: HeaderField[],
  header: Record<string, unknown>,
  onDate: string,
) {
  for (const f of fields.filter((x) => x.type === 'instrument')) {
    const id = S(header[f.key]).trim();
    if (!id) continue;
    const ins = (
      await query(
        db,
        `SELECT name, equipment_no, valid_until, status FROM qms_instruments WHERE id=$1::uuid AND deleted_at IS NULL`,
        id,
      )
    )[0];
    if (!ins) throw Errors.validation({ [f.key]: 'This instrument does not exist.' });
    const until =
      ins.valid_until instanceof Date
        ? ins.valid_until.toISOString().slice(0, 10)
        : S(ins.valid_until).slice(0, 10);
    if (S(ins.status) !== 'ACTIVE' || !until || until < onDate)
      throw new AppError(
        422,
        'QMS_INSTRUMENT_EXPIRED',
        `${S(ins.name)} (${S(ins.equipment_no)}) is not in calibration on ${onDate}.`,
        {
          [f.key]: 'This instrument is out of calibration.',
        },
      );
  }
}

export async function createInspection(
  caller: Caller,
  pageId: string,
  input: InspectionInput,
): Promise<Row> {
  const unitId = caller.ctx.unitId;
  if (!unitId) throw Errors.validation({ unit: 'Choose one unit in the top bar first.' });
  const fy = await fyOfCaller(caller);
  const id = await prisma.$transaction(async (tx) => {
    const header = input.header ?? {};
    // the customer comes from the header (the form may be customer specific), so read it before picking the template
    const provisional = input.templateId
      ? await resolveTemplate(tx, input.kind, null, unitId, input.templateId)
      : null;
    const baseFields = provisional ? fieldsOf(provisional) : await defaultFields(tx, input.kind);
    const tpl =
      provisional ??
      (await resolveTemplate(tx, input.kind, refsOf(baseFields, header).customerId, unitId));
    const fields = fieldsOf(tpl);
    const refs = refsOf(fields, header);
    const errs = headerErrors(fields, header, { requireAll: false });
    if (Object.keys(errs).length) throw Errors.validation(errs);
    await assertRefs(tx, refs);
    const plan = await pickPlan(
      tx,
      input.kind,
      refs.itemId ?? input.itemId ?? null,
      refs.customerId,
      input.planId,
    );
    const rows = judgeAll(input.rows ?? planRows(plan), samplesOf(rowCfg(tpl).readings, header));
    await assertChecksAllowed(tx, rows);
    const date = input.docDate ?? todayIst();
    const no = await number(tx, input.kind, unitId, fy.id);
    const rid = await insertRow(tx, 'qms_inspections', {
      unitId,
      fyId: fy.id,
      number: no,
      kind: input.kind,
      status: 'Draft',
      templateId: S(tpl.id),
      templateSnapshot: {
        code: tpl.code,
        name: tpl.name,
        version: tpl.version,
        headerFields: fields,
        rowConfig: tpl.row_config,
      },
      planId: plan ? S(plan.id) : null,
      docDate: date,
      customerId: refs.customerId,
      supplierId: refs.supplierId,
      itemId: refs.itemId ?? input.itemId ?? null,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      header,
      lotQty: num(input.lotQty),
      inspectorId: input.inspectorId ?? caller.auth.userId,
      createdById: caller.auth.userId,
      updatedById: caller.auth.userId,
    });
    await writeRows(tx, rid, rows);
    await audit(
      tx,
      caller,
      caller.auth.userId,
      'QMS_INSPECTION_CREATED',
      'qms_inspection',
      { id: rid, code: no },
      pageId,
      { kind: input.kind },
    );
    return rid;
  }, TX);
  return getInspection(caller, pageId, id);
}
async function defaultFields(db: Db, kind: string): Promise<HeaderField[]> {
  const t = (
    await query(
      db,
      `SELECT header_fields FROM qms_templates WHERE kind=$1 AND status='ACTIVE' AND customer_id IS NULL AND unit_id IS NULL`,
      kind,
    )
  )[0];
  return (t?.header_fields as HeaderField[] | undefined) ?? [];
}

export async function updateInspection(
  caller: Caller,
  pageId: string,
  id: string,
  ifMatch: number,
  body: Partial<Pick<InspectionInput, 'docDate' | 'header' | 'rows' | 'lotQty'>>,
): Promise<Row> {
  const sc = await inspectionScope(caller, pageId);
  await prisma.$transaction(async (tx) => {
    const cur = (
      await query(
        tx,
        `SELECT t.* FROM qms_inspections t WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql} FOR UPDATE OF t`,
        ...sc.args,
        id,
      )
    )[0];
    if (!cur) throw Errors.notFound('Inspection not found.');
    checkVersion(cur, ifMatch);
    if (S(cur.status) !== 'Draft') throw Errors.conflict('Only a Draft inspection can be edited.');
    const snap = cur.template_snapshot as {
      headerFields: HeaderField[];
      rowConfig: { readings?: number };
    };
    if (S(cur.source_type) === 'GRN_LINE' && body.lotQty !== undefined)
      throw Errors.conflict('The lot quantity of a goods-receipt lot cannot be changed.');
    const header = body.header ?? (cur.header as Record<string, unknown>);
    const errs = headerErrors(snap.headerFields, header, { requireAll: false });
    if (Object.keys(errs).length) throw Errors.validation(errs);
    const refs = refsOf(snap.headerFields, header);
    await assertRefs(tx, refs);
    if (body.rows) {
      const judged = judgeAll(body.rows, samplesOf(snap.rowConfig.readings, header));
      await assertChecksAllowed(tx, judged);
      await writeRows(tx, id, judged);
    }
    await exec(
      tx,
      `UPDATE qms_inspections SET header=$1::jsonb, doc_date=COALESCE($2::date, doc_date), lot_qty=CASE WHEN $3::boolean THEN $4::numeric ELSE lot_qty END,
         customer_id=$5::uuid, supplier_id=$6::uuid, item_id=$7::uuid, updated_by_id=$8::uuid, updated_at=now(), version=version+1 WHERE id=$9::uuid`,
      JSON.stringify(header),
      body.docDate ?? null,
      body.lotQty !== undefined,
      num(body.lotQty),
      refs.customerId,
      refs.supplierId,
      refs.itemId,
      caller.auth.userId,
      id,
    );
    await audit(
      tx,
      caller,
      caller.auth.userId,
      'QMS_INSPECTION_UPDATED',
      'qms_inspection',
      { id, code: S(cur.number) },
      pageId,
    );
  }, TX);
  return getInspection(caller, pageId, id);
}

// ------------------------------------------------------------------------------------------------ submit / decide / cancel
/** "Prepared by" / "Approved by" left empty on a form that has it gets the name of the person who did that step. */
async function signOff(tx: Db, cur: Row, key: 'prepared_by' | 'approved_by', userId: string): Promise<void> {
  const fields = (cur.template_snapshot as { headerFields?: HeaderField[] }).headerFields ?? [];
  if (!fields.some((f) => f.key === key) || S((cur.header as Record<string, unknown>)[key]).trim()) return;
  await exec(
    tx,
    `UPDATE qms_inspections SET header = header || jsonb_build_object($1::text, (SELECT name FROM users WHERE id=$2::uuid)) WHERE id=$3::uuid`,
    key,
    userId,
    S(cur.id),
  );
}
export async function submitInspection(
  caller: Caller,
  pageId: string,
  id: string,
  ifMatch: number,
  body: { result?: Result | undefined; note?: string | undefined },
): Promise<Row> {
  const sc = await inspectionScope(caller, pageId);
  await prisma.$transaction(async (tx) => {
    const cur = (
      await query(
        tx,
        `SELECT t.* FROM qms_inspections t WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql} FOR UPDATE OF t`,
        ...sc.args,
        id,
      )
    )[0];
    if (!cur) throw Errors.notFound('Inspection not found.');
    checkVersion(cur, ifMatch);
    if (S(cur.status) !== 'Draft')
      throw Errors.conflict('Only a Draft inspection can be submitted.');
    const snap = cur.template_snapshot as { headerFields: HeaderField[] };
    const header = cur.header as Record<string, unknown>;
    const errs = headerErrors(snap.headerFields, header);
    if (Object.keys(errs).length) throw Errors.validation(errs);
    await instrumentCheck(tx, snap.headerFields, header, todayIst());
    const rows = await query(
      tx,
      `SELECT row_status, check_type FROM qms_inspection_rows WHERE inspection_id=$1::uuid`,
      id,
    );
    if (rows.length === 0)
      throw Errors.validation({ rows: 'Add at least one characteristic to check.' });
    if (rows.some((r) => S(r.row_status) === 'PENDING'))
      throw Errors.validation({ rows: 'Fill in the readings of every row before submitting.' });
    const computed = sheetResult(
      rows.map((r) => ({ status: S(r.row_status) as RowStatus, checkType: S(r.check_type) as CheckType })),
    );
    const result = body.result ?? computed;
    if (!result)
      throw Errors.validation({ result: 'Choose accepted, rejected or conditionally accepted.' });
    if (computed === 'REJECTED' && result === 'ACCEPTED')
      throw new AppError(
        422,
        'QMS_READINGS_OUT_OF_LIMIT',
        'A reading is out of limit. The sheet cannot be marked accepted.',
        {
          result: 'A reading is out of limit. Choose rejected or conditionally accepted.',
        },
      );
    if (computed === 'CONDITIONAL' && result === 'ACCEPTED')
      throw new AppError(
        422,
        'QMS_CONDITION_NOT_MET',
        'A conditioned checkpoint is not met. Choose conditionally accepted or rejected.',
        { result: 'A conditioned checkpoint is not met. Choose conditionally accepted or rejected.' },
      );
    if ((result === 'CONDITIONAL' || result === 'DEVIATION') && (body.note ?? '').trim().length < 3)
      throw Errors.validation({ note: 'Say on what condition or deviation the lot is accepted.' });
    await exec(
      tx,
      `UPDATE qms_inspections SET status='Submitted', result=$1, result_note=$2, inspector_id=COALESCE(inspector_id,$3::uuid), submitted_at=now(),
         return_comment=NULL, returned_at=NULL, returned_by_id=NULL, updated_by_id=$3::uuid, updated_at=now(), version=version+1 WHERE id=$4::uuid`,
      result,
      body.note?.trim() || null,
      caller.auth.userId,
      id,
    );
    await signOff(tx, cur, 'prepared_by', caller.auth.userId);
    await event(tx, 'INSPECTION', id, 'SUBMITTED', caller.auth.userId, body.note);
    if (S(cur.kind) === 'INCOMING')
      await alertPeople(
        tx,
        (await qualityLeads(tx, S(cur.unit_id))).filter((u) => u !== caller.auth.userId),
        'quality.pending',
        `${S(cur.number)} is waiting for acceptance`,
        'An incoming inspection sheet was submitted and waits for the usage decision.',
        { type: 'qms_inspection', id },
        '/m/qms-incoming?tab=1',
        `quality-pending:${id}:${Number(cur.version)}`,
      );
    await audit(
      tx,
      caller,
      caller.auth.userId,
      'QMS_INSPECTION_SUBMITTED',
      'qms_inspection',
      { id, code: S(cur.number) },
      pageId,
      { result },
    );
  }, TX);
  return getInspection(caller, pageId, id);
}

/** Phase 13: what happens to a production lot when its Usage Decision is made (the manufacturing module registers it). */
type LotDecisionHook = (tx: Db, caller: Caller, lotId: string, accepted: string, rejected: string) => Promise<void>;
let lotHook: LotDecisionHook | null = null;
export const registerLotDecisionHook = (h: LotDecisionHook): void => {
  lotHook = h;
};

/** The rejection record of a usage decision that refused some or all pieces of a lot. */
async function raiseRejection(tx: Db, caller: Caller, lot: Row, rejected: string, note: string): Promise<void> {
  const kind = S(lot.kind) as Kind;
  const part = (
    await query(
      tx,
      `SELECT COALESCE((SELECT name FROM items WHERE id=$1::uuid), $2) AS p`,
      lot.item_id ?? null,
      S((lot.header as Record<string, unknown>).part) || S(lot.number),
    )
  )[0]!;
  const no = await NumberingService.allocate(tx, {
    pageId: 'qms:REJ',
    unitId: S(lot.unit_id),
    fyId: S(lot.fy_id),
    prefix: 'REJ',
  });
  await insertRow(tx, 'qms_rejections', {
    unitId: S(lot.unit_id),
    fyId: S(lot.fy_id),
    number: no,
    rejectDate: todayIst(),
    process: PROCESS_NAME[kind],
    itemId: lot.item_id ?? null,
    part: S(part.p).slice(0, 150),
    holdQty: rejected,
    defect: note.slice(0, 200),
    defectType: 'INSPECTION',
    disposition: kind === 'INCOMING' ? 'RETURN_TO_VENDOR' : 'HOLD',
    sourceInspectionId: S(lot.id),
    createdById: caller.auth.userId,
    updatedById: caller.auth.userId,
  });
}

/**
 * The same usage decision can be taken from the goods-receipt screen. This keeps the line's inspection lot in step:
 * the same guard applies (a rejected sheet releases nothing), rejected pieces get a rejection
 * record, and the lot is closed once the whole line is decided. `decide` moves the stock.
 */
export async function decideLotFromReceipt(
  tx: Db,
  caller: Caller,
  input: { grnLineId: string; acceptedQty: string; rejectedQty: string; rejectReason?: string | undefined },
  decide: () => Promise<unknown>,
): Promise<void> {
  const lot = (
    await query(
      tx,
      `SELECT t.* FROM qms_inspections t WHERE t.source_type='GRN_LINE' AND t.source_id=$1::uuid
          AND t.status IN ('Draft','Submitted') AND t.deleted_at IS NULL FOR UPDATE OF t`,
      input.grnLineId,
    )
  )[0];
  if (!lot) {
    await decide();
    return;
  }
  const acc = D(input.acceptedQty);
  const rej = D(input.rejectedQty);
  if (S(lot.result) === 'REJECTED' && acc.gt(0)) {
    const message = `Inspection ${S(lot.number)} says Rejected, so no quantity can be accepted.`;
    throw new AppError(422, 'QMS_REJECTED_SHEET', message, { acceptedQty: message });
  }
  await decide();
  const line = (
    await query(
      tx,
      `SELECT received_qty::text AS received, accepted_qty::text AS accepted, rejected_qty::text AS rejected, qc_state
         FROM goods_receipt_lines WHERE id=$1::uuid`,
      input.grnLineId,
    )
  )[0]!;
  const id = S(lot.id);
  const note = (input.rejectReason ?? '').trim();
  if (rej.gt(0)) await raiseRejection(tx, caller, lot, rej.toFixed(), note);
  const accepted = D(S(line.accepted));
  const rejected = D(S(line.rejected));
  if (S(line.qc_state) !== 'DONE') {
    // part of the line is still waiting: the open lot now covers only that remainder
    await exec(
      tx,
      `UPDATE qms_inspections SET lot_qty=$1::numeric, updated_by_id=$2::uuid, updated_at=now(), version=version+1 WHERE id=$3::uuid`,
      D(S(line.received)).minus(accepted).minus(rejected).toFixed(),
      caller.auth.userId,
      id,
    );
    return;
  }
  const decision = rejected.isZero() ? 'ACCEPTED' : accepted.isZero() ? 'REJECTED' : 'PARTIAL';
  await exec(
    tx,
    `UPDATE qms_inspections SET status='Decided', decision=$1, decision_note=$2, lot_qty=$3::numeric, accepted_qty=$4::numeric,
       rejected_qty=$5::numeric, decided_by_id=$6::uuid, decided_at=now(), updated_by_id=$6::uuid, updated_at=now(), version=version+1
     WHERE id=$7::uuid`,
    decision,
    note || null,
    S(line.received),
    accepted.toFixed(),
    rejected.toFixed(),
    caller.auth.userId,
    id,
  );
  await signOff(tx, lot, 'approved_by', caller.auth.userId);
  await event(tx, 'INSPECTION', id, decision === 'REJECTED' ? 'REJECTED' : 'ACCEPTED', caller.auth.userId, note);
  await audit(
    tx,
    caller,
    caller.auth.userId,
    'QMS_USAGE_DECISION',
    'qms_inspection',
    { id, code: S(lot.number) },
    'qms-incoming',
    { decision, accepted: accepted.toFixed(), rejected: rejected.toFixed(), from: 'goods receipt' },
  );
}

export interface DecideInput {
  acceptedQty: string | number;
  rejectedQty: string | number;
  note?: string | undefined;
}
/** The Usage Decision. Only a Submitted sheet; accepted + rejected must equal the lot; rejected stock goes to Blocked. */
export async function decideInspection(
  caller: Caller,
  pageId: string,
  id: string,
  body: DecideInput,
): Promise<Row> {
  const sc = await inspectionScope(caller, pageId);
  await prisma.$transaction(async (tx) => {
    const cur = (
      await query(
        tx,
        `SELECT t.* FROM qms_inspections t WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql} FOR UPDATE OF t`,
        ...sc.args,
        id,
      )
    )[0];
    if (!cur) throw Errors.notFound('Inspection not found.');
    if (S(cur.status) !== 'Submitted')
      throw Errors.conflict('Only a submitted inspection can get a usage decision.');
    const acc = D(S(body.acceptedQty));
    const rej = D(S(body.rejectedQty));
    if (acc.lt(0) || rej.lt(0) || acc.plus(rej).lte(0))
      throw Errors.validation({ acceptedQty: 'Enter the accepted and the rejected quantity.' });
    const result = S(cur.result) as Result;
    if (result === 'REJECTED' && acc.gt(0))
      throw new AppError(
        422,
        'QMS_REJECTED_SHEET',
        'A rejected sheet cannot release stock. Set accepted quantity to 0.',
        {
          acceptedQty: 'Accepted quantity must be 0 for a rejected sheet.',
        },
      );
    const lot = cur.lot_qty === null ? null : D(S(cur.lot_qty));
    if (lot && !acc.plus(rej).eq(lot))
      throw new AppError(
        422,
        'QC_QTY_MISMATCH',
        `Accepted + rejected must equal the lot of ${lot.toFixed()}.`,
        {
          acceptedQty: `Accepted + rejected must equal ${lot.toFixed()}.`,
        },
      );
    const note = (body.note ?? '').trim();
    const conditional = result === 'CONDITIONAL' || result === 'DEVIATION';
    if ((rej.gt(0) || conditional) && note.length < 3)
      throw Errors.validation({
        note: 'Give the reason (defect found, or the condition of acceptance).',
      });
    const decision = rej.isZero()
      ? conditional
        ? 'CONDITIONAL'
        : 'ACCEPTED'
      : acc.isZero()
        ? 'REJECTED'
        : 'PARTIAL';
    if (S(cur.source_type) === 'GRN_LINE')
      await qcDecide(tx, {
        grnLineId: S(cur.source_id),
        acceptedQty: acc.toFixed(),
        rejectedQty: rej.toFixed(),
        rejectReason: note || undefined,
        actorId: caller.auth.userId,
      });
    await exec(
      tx,
      `UPDATE qms_inspections SET status='Decided', decision=$1, decision_note=$2, accepted_qty=$3::numeric, rejected_qty=$4::numeric,
         decided_by_id=$5::uuid, decided_at=now(), updated_by_id=$5::uuid, updated_at=now(), version=version+1 WHERE id=$6::uuid`,
      decision,
      note || null,
      acc.toFixed(),
      rej.toFixed(),
      caller.auth.userId,
      id,
    );
    await signOff(tx, cur, 'approved_by', caller.auth.userId);
    await event(tx, 'INSPECTION', id, decision === 'REJECTED' ? 'REJECTED' : 'ACCEPTED', caller.auth.userId, note);
    // After the UPDATE (same transaction): the manufacturing hook re-reads the order's decided inspections
    // (syncOrder sums accepted_qty of status='Decided'), so the sheet must already be Decided here.
    if (S(cur.source_type) === 'MFG_LOT' && lotHook)
      await lotHook(tx, caller, S(cur.source_id), acc.toFixed(), rej.toFixed());
    if (rej.gt(0)) await raiseRejection(tx, caller, cur, rej.toFixed(), note);
    await audit(
      tx,
      caller,
      caller.auth.userId,
      'QMS_USAGE_DECISION',
      'qms_inspection',
      { id, code: S(cur.number) },
      pageId,
      {
        decision,
        accepted: acc.toFixed(),
        rejected: rej.toFixed(),
      },
    );
  }, TX);
  return getInspection(caller, pageId, id);
}

/**
 * Incoming lot (RM sheet or ISIR) put on hold: no stock moves and the sheet stays Submitted, so the usage decision can
 * still be taken later. The plant's seniors are told in the app and by e-mail to review the disposition.
 */
export async function holdInspection(caller: Caller, pageId: string, id: string, note: string): Promise<Row> {
  const text = note.trim();
  if (text.length < 3) throw Errors.validation({ note: 'Say why the lot is put on hold.' });
  const sc = await inspectionScope(caller, pageId);
  await prisma.$transaction(async (tx) => {
    const cur = (
      await query(tx, `SELECT t.* FROM qms_inspections t WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql} FOR UPDATE OF t`, ...sc.args, id)
    )[0];
    if (!cur) throw Errors.notFound('Inspection not found.');
    if (!['INCOMING', 'ISIR'].includes(S(cur.kind))) throw Errors.conflict('Only an incoming lot can be put on hold.');
    if (S(cur.status) !== 'Submitted') throw Errors.conflict('Only a submitted inspection can be put on hold.');
    await exec(
      tx,
      `UPDATE qms_inspections SET decision='HOLD', decision_note=$1, updated_by_id=$2::uuid, updated_at=now(), version=version+1 WHERE id=$3::uuid`,
      text,
      caller.auth.userId,
      id,
    );
    await event(tx, 'INSPECTION', id, 'HOLD', caller.auth.userId, text);
    await alertPeople(
      tx,
      (await seniorsOfPlant(tx, S(cur.unit_id))).filter((u) => u !== caller.auth.userId),
      'quality.hold',
      `${S(cur.number)} is on hold`,
      `Disposition review needed: ${text}`,
      { type: 'qms_inspection', id },
      `/m/${pageId}`,
      `quality-hold:${id}:${Number(cur.version)}`,
    );
    await audit(tx, caller, caller.auth.userId, 'QMS_INSPECTION_HELD', 'qms_inspection', { id, code: S(cur.number) }, pageId, { reason: text });
  }, TX);
  return getInspection(caller, pageId, id);
}

export async function cancelInspection(
  caller: Caller,
  pageId: string,
  id: string,
  reason: string,
): Promise<Row> {
  const sc = await inspectionScope(caller, pageId);
  await prisma.$transaction(async (tx) => {
    const cur = (
      await query(
        tx,
        `SELECT t.* FROM qms_inspections t WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql} FOR UPDATE OF t`,
        ...sc.args,
        id,
      )
    )[0];
    if (!cur) throw Errors.notFound('Inspection not found.');
    if (!['Draft', 'Submitted'].includes(S(cur.status)))
      throw Errors.conflict('A decided or cancelled inspection cannot be cancelled.');
    if (S(cur.source_type) === 'GRN_LINE')
      throw Errors.conflict(
        'This is the inspection lot of a goods receipt. Take the usage decision instead.',
      );
    await exec(
      tx,
      `UPDATE qms_inspections SET status='Cancelled', cancelled_at=now(), cancel_reason=$1, updated_by_id=$2::uuid, updated_at=now(), version=version+1 WHERE id=$3::uuid`,
      reason,
      caller.auth.userId,
      id,
    );
    await audit(
      tx,
      caller,
      caller.auth.userId,
      'QMS_INSPECTION_CANCELLED',
      'qms_inspection',
      { id, code: S(cur.number) },
      pageId,
      { reason },
    );
  }, TX);
  return getInspection(caller, pageId, id);
}

/** Pending Acceptance: send a submitted sheet back to the inspector. The comment is compulsory. */
export async function returnInspection(caller: Caller, pageId: string, id: string, comment: string): Promise<Row> {
  const text = comment.trim();
  if (text.length < 3) throw Errors.validation({ comment: 'Add a comment saying why the record is returned.' });
  const sc = await inspectionScope(caller, pageId);
  await prisma.$transaction(async (tx) => {
    const cur = (
      await query(tx, `SELECT t.* FROM qms_inspections t WHERE t.id=$${sc.args.length + 1}::uuid AND ${sc.sql} FOR UPDATE OF t`, ...sc.args, id)
    )[0];
    if (!cur) throw Errors.notFound('Inspection not found.');
    if (S(cur.status) !== 'Submitted') throw Errors.conflict('Only a submitted inspection can be returned.');
    await exec(
      tx,
      `UPDATE qms_inspections SET status='Draft', result=NULL, decision=NULL, decision_note=NULL, submitted_at=NULL, return_comment=$1, returned_at=now(), returned_by_id=$2::uuid,
         updated_by_id=$2::uuid, updated_at=now(), version=version+1 WHERE id=$3::uuid`,
      text,
      caller.auth.userId,
      id,
    );
    await event(tx, 'INSPECTION', id, 'RETURNED', caller.auth.userId, text);
    await alertPeople(
      tx,
      [cur.inspector_id, cur.created_by_id].filter(Boolean).map((x) => S(x)),
      'quality.returned',
      `${S(cur.number)} was returned to you`,
      text,
      { type: 'qms_inspection', id },
      `/m/${pageId}`,
      `quality-returned:${id}:${Number(cur.version)}`,
    );
    await audit(tx, caller, caller.auth.userId, 'QMS_INSPECTION_RETURNED', 'qms_inspection', { id, code: S(cur.number) }, pageId, {
      comment: text,
    });
  }, TX);
  return getInspection(caller, pageId, id);
}

/** Pre-fills a plan's rows for the screen (before the sheet exists). */
export async function planPreview(
  db: Db,
  kind: string,
  itemId: string | null,
  customerId: string | null,
  planId?: string,
) {
  const plan = await pickPlan(db, kind, itemId, customerId, planId);
  return { plan: plan ? norm(plan) : null, rows: planRows(plan) };
}
