// The pop-up forms of the Logistics, Fleet and Gate pages: the drop-down lists they offer, the record they open for
// View / Edit, the Edit itself, and the plant a new record is filed under.
import { z } from 'zod';
import { recordAudit } from '../../core/audit/audit-service';
import { prisma } from '../../core/db/prisma';
import { Errors } from '../../core/http/errors';
import { norm, query, exec } from '../procurement/core';
import type { Row } from '../procurement/core';
import type { Caller } from '../records/service';
import { fleetService } from './fleet-service';
import { evaluateDocumentExpiry } from './logistics-calc';
import { istDate } from '../approvals/errors';

/** The plant a new record belongs to: the one picked in the top bar, else the only one the person holds. */
export function plantOf(caller: Caller): string {
  const id = caller.ctx.unitId ?? (caller.ctx.unitIds.length === 1 ? caller.ctx.unitIds[0] : undefined);
  if (!id) {
    const msg = 'Choose one plant in the top bar first, then add the record.';
    throw Errors.validation({ unitId: msg }, msg);
  }
  return id;
}

// ------------------------------------------------------------------------------------------ drop-down lists
/** list name -> query ($1 = the caller's plants) returning id, label */
const LISTS: Record<string, string> = {
  suppliers: `SELECT id::text AS id, code || ' · ' || name AS label FROM suppliers WHERE deleted_at IS NULL AND $1::uuid[] IS NOT NULL ORDER BY name LIMIT 500`,
  transporters: `SELECT id::text AS id, code || ' · ' || name AS label FROM suppliers WHERE deleted_at IS NULL AND is_transporter AND $1::uuid[] IS NOT NULL ORDER BY name LIMIT 500`,
  customers: `SELECT id::text AS id, code || ' · ' || name AS label FROM customers WHERE deleted_at IS NULL AND $1::uuid[] IS NOT NULL ORDER BY name LIMIT 500`,
  routes: `SELECT id::text AS id, code || ' · ' || name AS label FROM routes WHERE deleted_at IS NULL AND status = 'ACTIVE' AND $1::uuid[] IS NOT NULL ORDER BY code LIMIT 500`,
  vehicles: `SELECT id::text AS id, reg_no || ' · ' || vehicle_type AS label FROM vehicles WHERE deleted_at IS NULL AND unit_id = ANY($1::uuid[]) ORDER BY reg_no LIMIT 500`,
  drivers: `SELECT id::text AS id, name || ' · ' || licence_no AS label FROM drivers WHERE deleted_at IS NULL AND $1::uuid[] IS NOT NULL ORDER BY name LIMIT 500`,
  'doc-types': `SELECT code AS id, name AS label FROM vehicle_document_types WHERE $1::uuid[] IS NOT NULL ORDER BY name`,
  'rate-cards': `SELECT f.id::text AS id, f.code || ' · ' || r.name || ' · ' || f.vehicle_type AS label FROM freight_rate_cards f JOIN routes r ON r.id = f.route_id
    WHERE f.deleted_at IS NULL AND f.status = 'APPROVED' AND $1::uuid[] IS NOT NULL ORDER BY f.code LIMIT 500`,
  shipments: `SELECT s.id::text AS id, s.shipment_no || COALESCE(' · ' || c.name, '') AS label FROM shipments s LEFT JOIN customers c ON c.id = s.customer_id
    WHERE s.deleted_at IS NULL AND s.status <> 'CANCELLED' AND s.unit_id = ANY($1::uuid[]) ORDER BY s.created_at DESC LIMIT 200`,
  // shipments whose delivery has not been proved yet
  'pod-shipments': `SELECT s.id::text AS id, s.shipment_no || COALESCE(' · ' || c.name, '') AS label FROM shipments s LEFT JOIN customers c ON c.id = s.customer_id
    WHERE s.deleted_at IS NULL AND s.status NOT IN ('CANCELLED','CLOSED') AND s.unit_id = ANY($1::uuid[])
      AND NOT EXISTS (SELECT 1 FROM pods p WHERE p.shipment_id = s.id) ORDER BY s.created_at DESC LIMIT 200`,
  // posted deliveries that are on no live shipment yet
  deliveries: `SELECT d.id::text AS id, d.number || ' · ' || c.name AS label FROM sales_dispatches d JOIN customers c ON c.id = d.customer_id
    WHERE upper(d.status) = 'POSTED' AND d.unit_id = ANY($1::uuid[])
      AND NOT EXISTS (SELECT 1 FROM shipment_lines l JOIN shipments s ON s.id = l.shipment_id WHERE l.dispatch_id = d.id AND s.deleted_at IS NULL AND s.status <> 'CANCELLED')
    ORDER BY d.dispatch_date DESC LIMIT 200`,
  // delivery lines that have not left through the gate yet
  'dispatch-lines': `SELECT l.id::text AS id, d.number || ' · ' || c.name || ' · ' || COALESCE(i.name, 'item') || ' · ' || trim_scale(l.qty - COALESCE(g.qty, 0))::text || ' to go' AS label
    FROM sales_dispatches d JOIN sales_dispatch_lines l ON l.dispatch_id = d.id JOIN customers c ON c.id = d.customer_id LEFT JOIN items i ON i.id = l.item_id
    LEFT JOIN LATERAL (SELECT sum(x.qty) AS qty FROM gate_pass_lines x JOIN gate_passes p ON p.id = x.gate_pass_id WHERE x.dispatch_line_id = l.id AND p.status <> 'CANCELLED' AND p.deleted_at IS NULL) g ON true
    WHERE upper(d.status) = 'POSTED' AND d.unit_id = ANY($1::uuid[]) AND l.qty > COALESCE(g.qty, 0) ORDER BY d.dispatch_date DESC LIMIT 200`,
  items: `SELECT id::text AS id, code || ' · ' || name AS label FROM items WHERE deleted_at IS NULL AND $1::uuid[] IS NOT NULL ORDER BY code LIMIT 1000`,
  warehouses: `SELECT id::text AS id, code || ' · ' || name AS label FROM warehouses WHERE deleted_at IS NULL AND NOT is_returnable AND unit_id = ANY($1::uuid[]) ORDER BY code`,
  'returnable-warehouses': `SELECT id::text AS id, code || ' · ' || name AS label FROM warehouses WHERE deleted_at IS NULL AND is_returnable AND unit_id = ANY($1::uuid[]) ORDER BY code`,
};

export async function optionList(caller: Caller, name: string): Promise<Row[]> {
  const sql = LISTS[name];
  if (!sql) throw Errors.notFound('Unknown list.');
  const units = caller.ctx.unitId ? [caller.ctx.unitId] : caller.ctx.unitIds;
  return query(prisma, sql, units);
}

// ------------------------------------------------------------------------------------------ view / edit
const text = (max: number) => z.string().trim().max(max).nullable();
const need = (max: number) => z.string().trim().min(1, 'This field is required.').max(max);
const num = z.number({ invalid_type_error: 'Enter a number.' }).min(0, 'This cannot be negative.');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Choose a date.').nullable();
const link = z.string().uuid().nullable();

interface Editable {
  table: string;
  /** SQL (alias t) of the plant of the row; null: the records belong to no plant */
  plant: string | null;
  /** the fields that may be changed; the column is the snake_case of the name */
  fields: Record<string, z.ZodTypeAny>;
  /** SQL (alias t) that is true while the row may still be changed, and what to say when it may not */
  open?: [string, string];
  /** extra columns shown by View */
  show?: string;
  touch?: boolean;
}

const GATE: Editable = {
  table: 'gate_passes',
  plant: 't.unit_id',
  fields: {
    partyName: text(150), vehicleNo: need(20), driverName: text(120), driverMobile: text(20), challanRef: text(60),
    purpose: text(200), ewayBillNo: text(20), ewayVehicleNo: text(20), expectedReturnDate: date,
  },
  open: [
    `t.status IN ('DRAFT','AT_GATE','INSIDE') AND NOT (t.pass_type IN ('RETURNABLE','NON_RETURNABLE') AND t.approval_status = 'APPROVED')`,
    'This gate pass is already approved or has left the gate, so it cannot be changed.',
  ],
  touch: true,
};
const SHIPMENT: Editable = {
  table: 'shipments',
  plant: 't.unit_id',
  fields: {
    customerId: link, transporterId: link, routeId: link, vehicleId: link, hiredVehicleNo: text(20), driverId: link,
    plannedDispatchAt: date, plannedDeliveryAt: date, lrNo: text(40), ewayBillNo: text(20), weightKg: num, volumeCbm: num,
  },
  open: [`t.status IN ('PLANNED','LOADING')`, 'This shipment has already left, so it cannot be changed. Add a tracking update instead.'],
  touch: true,
};
const POD: Editable = {
  table: 'pods',
  plant: '(SELECT s.unit_id FROM shipments s WHERE s.id = t.shipment_id)',
  fields: { receiverName: need(120), receiverMobile: text(20), deliveredAt: date, remarks: text(300) },
  open: ['NOT t.billing_released', 'Billing is already released for this proof of delivery.'],
};

export const EDITABLE_PAGES: Record<string, Editable> = {
  'log-routes': {
    table: 'routes',
    plant: null,
    fields: {
      name: need(150), originPlace: need(150), destinationPlace: need(150), distanceKm: num, stdTransitHrs: num, tollCost: num,
      restrictionText: text(300), primaryTransporterId: link, status: z.enum(['ACTIVE', 'INACTIVE']),
    },
  },
  'log-shipments': SHIPMENT,
  'log-tracking': SHIPMENT,
  'log-pod': POD,
  'customer-receipts': POD,
  'container-track': { table: 'containers', plant: null, fields: { containerType: need(20), owner: text(120), freeDays: num } },
  'fleet-vehicles': {
    table: 'vehicles',
    plant: 't.unit_id',
    fields: {
      vehicleType: need(30), ownership: z.enum(['OWN', 'LEASED']), makeModel: text(120), fuelType: z.enum(['DIESEL', 'PETROL', 'CNG', 'ELECTRIC']),
      tankCapacityL: num, stdKmpl: num, currentOdometer: num, status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']),
    },
    touch: true,
  },
  'fleet-drivers': {
    table: 'drivers',
    plant: null,
    fields: { name: need(150), mobile: need(20), licenceClass: need(20), licenceExpiry: need(10), status: z.enum(['ACTIVE', 'ON_LEAVE', 'INACTIVE']) },
    touch: true,
  },
  'fleet-fuel': {
    table: 'fuel_logs',
    plant: 't.unit_id',
    fields: { driverId: link, vendorId: link, odometer: num, litres: num.positive('Enter the litres filled.'), rate: num },
    open: [`t.status = 'DRAFT'`, 'This fuel entry is already posted to accounts, so it cannot be changed.'],
    show: ', t.amount, t.kmpl, t.status, t.fuel_no, t.filled_at',
    touch: true,
  },
  'fleet-service': {
    table: 'vehicle_services',
    plant: 't.unit_id',
    fields: {
      serviceType: need(40), dueKm: num.nullable(), dueDate: date, serviceDate: date, odometer: num.nullable(), vendorId: link,
      downtimeHrs: num, status: z.enum(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED']),
    },
    open: [`t.status NOT IN ('POSTED','CANCELLED')`, 'This service job is already posted, so it cannot be changed.'],
    touch: true,
  },
  'fleet-documents': {
    table: 'vehicle_documents',
    plant: '(SELECT v.unit_id FROM vehicles v WHERE v.id = t.vehicle_id)',
    fields: { docNo: need(60), issueDate: date, expiryDate: need(10), authority: text(120) },
  },
  'gate-in': GATE,
  'gate-out': GATE,
  'gate-return': GATE,
  'gate-nonreturn': GATE,
  'ops-visitors': {
    table: 'visitor_passes',
    plant: 't.unit_id',
    fields: { visitorName: need(120), company: text(120), mobile: text(15), purpose: need(300), visitDate: need(10), plannedOut: z.string().nullable(), vehicleNo: text(20) },
    open: [`t.status = 'PRE_REGISTERED'`, 'Only a visit that is not yet approved can be changed.'],
  },
};

const column = (field: string): string => field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function defOf(pageId: string): Editable {
  const def = EDITABLE_PAGES[pageId];
  if (!def) throw Errors.notFound('This page has no records to change.');
  return def;
}

async function load(caller: Caller, def: Editable, id: string): Promise<Row> {
  if (!UUID.test(id)) throw Errors.notFound('Record not found.');
  const cols = Object.keys(def.fields).map((f) => `t.${column(f)}`).join(', ');
  const row = (
    await query(
      prisma,
      `SELECT t.id::text AS id, ${cols}${def.show ?? ''}, ${def.plant ?? 'NULL::uuid'}::text AS plant_id,
              ${def.open ? `(${def.open[0]})` : 'true'} AS can_change FROM ${def.table} t WHERE t.id = $1::uuid`,
      id,
    )
  )[0];
  if (!row || (row.plant_id && !caller.ctx.unitIds.includes(String(row.plant_id)))) throw Errors.notFound('Record not found.');
  return row;
}

export async function readRecord(caller: Caller, pageId: string, id: string): Promise<Row> {
  return norm(await load(caller, defOf(pageId), id));
}

export async function editRecord(caller: Caller, pageId: string, id: string, body: Record<string, unknown>): Promise<Row> {
  const def = defOf(pageId);
  const current = await load(caller, def, id);
  if (def.open && !current.can_change) throw Errors.conflict(def.open[1]);
  const given = Object.fromEntries(Object.entries(def.fields).filter(([f]) => body[f] !== undefined));
  if (Object.keys(given).length === 0) throw Errors.validation({ form: 'Nothing to change.' });
  const parsed = z.object(given).safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw Errors.validation({ [String(issue.path[0])]: issue.message }, issue.message);
  }
  const values = parsed.data as Record<string, unknown>;
  const table = def.table;
  if (table === 'shipments' && (values.vehicleId || values.driverId)) {
    await fleetService.assertVehicleAndDriverValid(prisma, values.vehicleId as string | null, values.driverId as string | null);
  }
  const types = await query(prisma, `SELECT column_name, udt_name FROM information_schema.columns WHERE table_name = $1`, table);
  const typeOf = new Map(types.map((r) => [String(r.column_name), String(r.udt_name)]));
  const names = Object.keys(values);
  const sets = names.map((f, i) => {
    const type = typeOf.get(column(f)) ?? 'text';
    return `${column(f)} = $${i + 2}::${type === 'varchar' || type === 'bpchar' ? 'text' : type}`;
  });
  await exec(
    prisma,
    `UPDATE ${table} SET ${sets.join(', ')}${def.touch ? ', updated_at = now()' : ''} WHERE id = $1::uuid`,
    id,
    ...names.map((f) => (values[f] === '' ? null : values[f])),
  );
  // figures that follow from what was changed
  if (table === 'fuel_logs') await exec(prisma, `UPDATE fuel_logs SET amount = round(litres * rate, 2) WHERE id = $1::uuid`, id);
  if (table === 'vehicle_documents' && typeof values.expiryDate === 'string') {
    await exec(prisma, `UPDATE vehicle_documents SET status = $2 WHERE id = $1::uuid`, id, evaluateDocumentExpiry(values.expiryDate.slice(0, 10), istDate()).status);
  }
  await recordAudit({ action: `${pageId}.edit`, actorId: caller.auth.userId, targetType: table, targetId: id, detail: { pageId, fields: names } }, prisma);
  return readRecord(caller, pageId, id);
}
