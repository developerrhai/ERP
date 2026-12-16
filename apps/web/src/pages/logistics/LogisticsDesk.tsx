// Every Logistics, Fleet, Gate and Visitor page: the shared register of the open tab (View, Edit, Email, PDF, Word,
// Excel, Print, Move Forward, Docs), the page's Add buttons and the steps a record goes through.
import { ExtraCells, ExtraHead } from '../../components/ExtraColumns';
import { useState, type ReactNode } from 'react';
import { Modal } from '../../components/Modal';
import { printFile } from '../../lib/docsMailApi';
import { download, request } from '../../lib/api';
import { post } from '../../lib/scmApi';
import { useLoad } from '../../lib/useLoad';
import type { ActionSet } from '../../types';
import { useFrame } from '../frame/V40TabFrame';
import type { V40Row } from '../sales/salesV40Api';
import { Confirm, WmsRegister, recordOf, useWmsActions } from '../wms/WmsRegister';
import { FormPopup, type Field, type FormSpec } from './FormPopup';

const get = async <T,>(path: string): Promise<T> => (await request<T>(path)).data;
const patch = (path: string, body: unknown): Promise<unknown> => request(path, { method: 'PATCH', body: JSON.stringify(body) });

const f = (name: string, label: string, extra: Omit<Field, 'name' | 'label'> = {}): Field => ({ name, label, ...extra });
const req = { required: true } as const;
const pick = (...values: string[]): [string, string][] => values.map((v) => [v, v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ')]);
const today = (): string => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

// ------------------------------------------------------------------------------------------ the fields of each record
const ROUTE = [
  f('name', 'Route name', req), f('originPlace', 'Origin', req), f('destinationPlace', 'Destination', req),
  f('distanceKm', 'Distance (km)', { type: 'number', ...req }), f('stdTransitHrs', 'Standard transit (hours)', { type: 'number', ...req }),
  f('tollCost', 'Toll cost (₹)', { type: 'number' }), f('primaryTransporterId', 'Primary transporter', { list: 'transporters' }), f('restrictionText', 'Restrictions'),
];
const SHIPMENT = [
  f('customerId', 'Customer', { list: 'customers' }), f('transporterId', 'Transporter', { list: 'transporters' }), f('routeId', 'Route', { list: 'routes' }),
  f('vehicleId', 'Own vehicle', { list: 'vehicles' }), f('hiredVehicleNo', 'Hired vehicle no.'), f('driverId', 'Driver', { list: 'drivers' }),
  f('plannedDispatchAt', 'Planned dispatch', { type: 'date' }), f('plannedDeliveryAt', 'Planned delivery', { type: 'date' }),
  f('lrNo', 'LR no.'), f('ewayBillNo', 'E-way bill no.'), f('weightKg', 'Weight (kg)', { type: 'number' }), f('volumeCbm', 'Volume (cbm)', { type: 'number' }),
];
const POD = [f('deliveredAt', 'Delivery date', { type: 'date', ...req }), f('receiverName', 'Received by', req), f('receiverMobile', 'Receiver mobile'), f('remarks', 'Remarks')];
const TRANSPORTER = [
  f('transin', 'TRANSIN'), f('pan', 'PAN'), f('vehicleTypes', 'Vehicle types', { hint: 'Separate with commas, e.g. 14FT, 20FT' }),
  f('insuranceValidTill', 'Insurance valid till', { type: 'date' }), f('rating', 'Rating (0 to 5)', { type: 'number', initial: 5 }),
  f('gtaRcm', 'GST is paid under reverse charge (GTA)', { type: 'check', initial: true }),
];
const VEHICLE = [
  f('vehicleType', 'Vehicle type', req), f('ownership', 'Ownership', { choices: pick('OWN', 'LEASED'), initial: 'OWN', ...req }),
  f('makeModel', 'Make and model'), f('fuelType', 'Fuel', { choices: pick('DIESEL', 'PETROL', 'CNG', 'ELECTRIC'), initial: 'DIESEL', ...req }),
  f('tankCapacityL', 'Tank capacity (litres)', { type: 'number', initial: 60 }), f('stdKmpl', 'Standard km per litre', { type: 'number', initial: 4.5 }),
  f('currentOdometer', 'Odometer (km)', { type: 'number', initial: 0 }),
];
const DRIVER = [
  f('name', 'Driver name', req), f('mobile', 'Mobile', req), f('licenceClass', 'Licence class', { initial: 'HMV', ...req }),
  f('licenceExpiry', 'Licence valid till', { type: 'date', ...req }),
];
const FUEL = [
  f('driverId', 'Driver', { list: 'drivers' }), f('vendorId', 'Fuel vendor', { list: 'suppliers' }), f('odometer', 'Odometer (km)', { type: 'number', ...req }),
  f('litres', 'Litres filled', { type: 'number', ...req }), f('rate', 'Rate per litre (₹)', { type: 'number', ...req }),
];
const SERVICE = [
  f('serviceType', 'Service type', { initial: 'PREVENTIVE', ...req }), f('dueDate', 'Due date', { type: 'date' }), f('dueKm', 'Due at km', { type: 'number' }),
  f('serviceDate', 'Service date', { type: 'date' }), f('odometer', 'Odometer (km)', { type: 'number' }), f('vendorId', 'Workshop', { list: 'suppliers' }),
  f('downtimeHrs', 'Downtime (hours)', { type: 'number', initial: 0 }),
];
const VEHICLE_DOC = [f('docNo', 'Document no.', req), f('issueDate', 'Issue date', { type: 'date' }), f('expiryDate', 'Valid till', { type: 'date', ...req }), f('authority', 'Issuing authority')];
const GATE_EDIT = [
  f('partyName', 'Party name'), f('vehicleNo', 'Vehicle no.', req), f('driverName', 'Driver name'), f('driverMobile', 'Driver mobile'),
  f('challanRef', 'Challan / reference'), f('purpose', 'Purpose'), f('ewayBillNo', 'E-way bill no.'), f('ewayVehicleNo', 'Vehicle no. on e-way bill'),
  f('expectedReturnDate', 'Expected return', { type: 'date' }),
];
const VEHICLE_NO = [f('vehicleNo', 'Vehicle no.', req), f('driverName', 'Driver name'), f('driverMobile', 'Driver mobile')];
const VISITOR = [
  f('visitorName', 'Visitor name', req), f('company', 'Company'), f('mobile', 'Mobile'), f('purpose', 'Purpose', req),
  f('visitDate', 'Visit date', { type: 'date', ...req }), f('plannedOut', 'Planned out', { type: 'datetime' }), f('vehicleNo', 'Vehicle no.'),
];
const types = (v: unknown): string[] => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Titles of the pages, and which statuses may still be edited (the server enforces the same). */
const PAGES: Record<string, { title: string; sub: string; edit?: string; editable?: (status: string) => boolean }> = {
  'log-transporters': { title: 'Transporter Master', sub: 'Carriers, their lanes, rate cards and compliance.', edit: 'transporter' },
  'log-routes': { title: 'Route Management', sub: 'Routes with distance, transit time, toll and restrictions.', edit: 'route' },
  'log-freight': { title: 'Freight Calculation', sub: 'Rate cards and the freight worked out from them.' },
  'log-shipments': { title: 'Shipment Scheduling', sub: 'Plan shipments, allocate carriers and vehicles.', edit: 'shipment', editable: (s) => s === 'PLANNED' || s === 'LOADING' },
  'log-tracking': { title: 'Shipment Tracking', sub: 'Where each shipment is and what is running late.', edit: 'shipment', editable: (s) => s === 'PLANNED' || s === 'LOADING' },
  'log-pod': { title: 'POD Tracking', sub: 'Proof of delivery and release for billing.', edit: 'proof of delivery', editable: (s) => s === 'Received' },
  'customer-receipts': { title: 'Customer Material Receipt', sub: 'What the customer received, short or damaged.', edit: 'receipt', editable: (s) => s === 'Received' },
  'container-track': { title: 'Container Tracking', sub: 'Containers, their movements and return.', edit: 'container' },
  'fleet-vehicles': { title: 'Fleet Vehicles', sub: 'Own and leased vehicles with their compliance dates.', edit: 'vehicle' },
  'fleet-drivers': { title: 'Drivers', sub: 'Drivers, licences and assigned vehicles.', edit: 'driver' },
  'fleet-fuel': { title: 'Fuel Management', sub: 'Fuel fills, mileage and variance.', edit: 'fuel entry', editable: (s) => s === 'DRAFT' },
  'fleet-service': { title: 'Vehicle Service', sub: 'Service plan, job cards and cost.', edit: 'service job', editable: (s) => s !== 'POSTED' && s !== 'CANCELLED' },
  'fleet-documents': { title: 'Vehicle Documents', sub: 'Registration, insurance, fitness, permit and pollution papers.', edit: 'document' },
  'gate-in': { title: 'Inward Gate', sub: 'Vehicles and material coming in.', edit: 'gate pass', editable: (s) => s === 'DRAFT' || s === 'INSIDE' },
  'gate-out': { title: 'Outward Gate', sub: 'Dispatch vehicles going out against posted deliveries.', edit: 'gate pass', editable: (s) => s === 'DRAFT' },
  'gate-return': { title: 'Returnable Gate Pass', sub: 'Material sent out that has to come back.', edit: 'gate pass', editable: (s) => s === 'DRAFT' },
  'gate-nonreturn': { title: 'Non-Returnable Gate Pass', sub: 'Material that leaves for good.', edit: 'gate pass', editable: (s) => s === 'DRAFT' },
  'ops-visitors': { title: 'Visitor Management', sub: 'Pre-register, approve, check in and check out. Only the last 4 characters of an ID are kept.', edit: 'visit', editable: (s) => s === 'PRE_REGISTERED' },
};

export const LOGISTICS_DESK_PAGES: ReadonlySet<string> = new Set(Object.keys(PAGES));

// ------------------------------------------------------------------------------------------ rate cards of the freight page
interface RateCard {
  id: string;
  code: string;
  supplierName: string;
  routeName: string;
  vehicleType: string;
  basis: string;
  validTill: string;
  status: string;
}

function RateCards({ reloadKey, canApprove, onApprove }: { reloadKey: number; canApprove: boolean; onApprove: (c: RateCard) => void }) {
  const cards = useLoad(() => get<RateCard[]>('/freight-rate-cards'), [reloadKey]);
  return (
    <section className="sv40-panel" aria-label="Rate cards">
      <h3>Rate cards</h3>
      {cards.error ? <p role="alert">{cards.error}</p> : null}
      <div className="table-wrap">
        <table className="register-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Transporter</th>
              <th>Route</th>
              <th>Vehicle type</th>
              <th>Basis</th>
              <th>Valid till</th>
              <th>Status</th>
              <th />
            <ExtraHead />
            </tr>
          </thead>
          <tbody>
            {(cards.data ?? []).map((c) => (
              <tr key={c.id}>
                <td>{c.code}</td>
                <td>{c.supplierName}</td>
                <td>{c.routeName}</td>
                <td>{c.vehicleType}</td>
                <td>{c.basis.replace(/_/g, ' ')}</td>
                <td>{String(c.validTill).slice(0, 10)}</td>
                <td>{c.status}</td>
                <td>
                  {canApprove && c.status !== 'APPROVED' ? (
                    <button type="button" className="btn sm primary" onClick={() => onApprove(c)}>
                      Approve
                    </button>
                  ) : null}
                </td>
                <ExtraCells id={c.id} />
              </tr>
            ))}
            {cards.data?.length === 0 ? (
              <tr>
                <td colSpan={8}>No rate card yet. Add one, have it approved, then calculate freight with it.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------ the page
export function LogisticsDesk({ pageId, actions }: { pageId: string; actions: ActionSet }) {
  const page = PAGES[pageId]!;
  const act = useWmsActions();
  const frame = useFrame();
  const [form, setForm] = useState<FormSpec | null>(null);
  const [ask, setAsk] = useState<{ title: string; text: string; action: string; yes: () => void } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const open = (spec: FormSpec): void => {
    act.setError('');
    setForm(spec);
  };

  // whether each returnable / non-returnable pass is approved, and what is still to come back
  const passType = pageId === 'gate-return' ? 'RETURNABLE' : pageId === 'gate-nonreturn' ? 'NON_RETURNABLE' : '';
  const passes = useLoad(
    () => (passType ? get<{ id: string; approvalStatus: string; lines: { balance_qty: number | string }[] }[]>(`/gate-passes?passType=${passType}`) : Promise.resolve([])),
    [passType, act.reloadKey],
  );

  // ---------------------------------------------------------------- add
  const newRecord = (title: string, fields: Field[], submit: FormSpec['submit'], lines?: FormSpec['lines']): FormSpec => ({
    title,
    fields,
    ...(lines ? { lines } : {}),
    save: 'Save',
    done: `${title.replace(/^(New|Add|Record) /, '').replace(/^./, (c) => c.toUpperCase())} saved.`,
    submit,
  });
  const button = (label: string, spec: () => FormSpec) => ({ label, onClick: () => open(spec()) });

  const gatePass = (title: string, passType: 'RETURNABLE' | 'NON_RETURNABLE'): FormSpec =>
    newRecord(
      title,
      [
        f('supplierId', 'Supplier / job worker', { list: 'suppliers' }), f('partyName', 'Or party name'), ...VEHICLE_NO,
        f('purpose', 'Purpose / reason', req), ...(passType === 'RETURNABLE' ? [f('expectedReturnDate', 'Expected return', { type: 'date', ...req })] : []),
        f('ewayBillNo', 'E-way bill no.', { hint: 'Required above ₹50,000' }), f('ewayVehicleNo', 'Vehicle no. on e-way bill'),
      ],
      (v, lines) => post('/gate-passes', { ...v, direction: 'OUT', passType, lines }),
      {
        label: 'Material',
        min: 1,
        fields: [
          f('description', 'Description', req), f('qty', 'Quantity', { type: 'number', ...req }), f('uom', 'Unit', { initial: 'NOS' }),
          f('unitRate', 'Value per unit (₹)', { type: 'number' }), f('itemId', 'Stock item (if it is one)', { list: 'items' }),
          f('sourceWarehouseId', 'Taken from warehouse', { list: 'warehouses' }),
          ...(passType === 'RETURNABLE' ? [f('outWarehouseId', 'Held in returnable store', { list: 'returnable-warehouses' })] : []),
        ],
      },
    );

  const podForm = (title: string): FormSpec =>
    newRecord(
      title,
      [f('shipmentId', 'Shipment', { list: 'pod-shipments', ...req }), ...POD.map((x) => (x.name === 'deliveredAt' ? { ...x, initial: today() } : x))],
      (v, lines) => post('/pods', { ...v, lines: lines.map((l) => ({ shortQty: 0, damageQty: 0, ...l })) }),
      { label: 'Short or damaged material', fields: [f('itemId', 'Item', { list: 'items', ...req }), f('shortQty', 'Short qty', { type: 'number' }), f('damageQty', 'Damaged qty', { type: 'number' })] },
    );

  const ADD: Record<string, { label: string; onClick: () => void }[]> = {
    'log-transporters': [
      button('＋ Add Transporter', () =>
        newRecord('New transporter', [f('supplierId', 'Supplier', { list: 'suppliers', hint: 'A transporter is one of your suppliers', ...req }), ...TRANSPORTER], ({ supplierId, vehicleTypes, ...v }) =>
          post(`/transporters/${String(supplierId)}/profile`, { ...v, vehicleTypes: types(vehicleTypes) }),
        ),
      ),
    ],
    'log-routes': [button('＋ Add Route', () => newRecord('New route', [f('code', 'Route code', req), ...ROUTE], (v) => post('/routes', v)))],
    'log-freight': [
      button('＋ Calculate Freight', () =>
        newRecord(
          'New freight calculation',
          [
            f('rateCardId', 'Approved rate card', { list: 'rate-cards', ...req }), f('shipmentId', 'Shipment', { list: 'shipments' }),
            f('weightKg', 'Weight (kg)', { type: 'number' }), f('volumeCbm', 'Volume (cbm)', { type: 'number' }),
            f('distanceKm', 'Distance (km)', { type: 'number', hint: 'Empty: the route distance' }), f('loadingAmount', 'Loading charges (₹)', { type: 'number' }),
            f('otherAmount', 'Other charges (₹)', { type: 'number' }), f('billedAmount', 'Amount billed by transporter (₹)', { type: 'number' }),
          ],
          (v) => post('/freight/calculate', { ...v, save: true }),
        ),
      ),
      button('＋ Add Rate Card', () =>
        newRecord(
          'New rate card',
          [
            f('code', 'Rate card code', req), f('supplierId', 'Transporter', { list: 'transporters', ...req }), f('routeId', 'Route', { list: 'routes', ...req }),
            f('vehicleType', 'Vehicle type', req), f('basis', 'Charged', { choices: pick('PER_TRIP', 'PER_KM', 'PER_KG_SLAB', 'PER_CBM'), initial: 'PER_TRIP', ...req }),
            f('flatRate', 'Rate (₹)', { type: 'number' }), f('minCharge', 'Minimum charge (₹)', { type: 'number' }), f('minKm', 'Minimum km', { type: 'number' }),
            f('fuelSurchargePct', 'Fuel surcharge %', { type: 'number' }), f('validFrom', 'Valid from', { type: 'date', initial: today(), ...req }),
            f('validTill', 'Valid till', { type: 'date', ...req }),
          ],
          (v, slabs) => post('/freight-rate-cards', { ...v, slabs }),
          { label: 'Weight slabs (only for per kg)', fields: [f('fromQty', 'From kg', { type: 'number', ...req }), f('toQty', 'To kg', { type: 'number', ...req }), f('rate', 'Rate per kg (₹)', { type: 'number', ...req })] },
        ),
      ),
    ],
    'log-shipments': [
      button('＋ Schedule Shipment', () =>
        newRecord('New shipment', SHIPMENT, (v, lines) => post('/shipments', { ...v, lines }), {
          label: 'Deliveries carried',
          fields: [f('dispatchId', 'Posted delivery', { list: 'deliveries', ...req })],
        }),
      ),
    ],
    'log-tracking': [button('＋ Tracking Update', () => trackingForm())],
    'log-pod': [button('＋ Record POD', () => podForm('Record proof of delivery'))],
    'customer-receipts': [button('＋ Record Receipt', () => podForm('Record customer receipt'))],
    'container-track': [
      button('＋ Add Container', () =>
        newRecord(
          'New container',
          [
            f('containerNo', 'Container no.', { hint: 'ISO 6346, e.g. MSKU1234565', ...req }), f('containerType', 'Type', { choices: pick('20GP', '40GP', '40HC', 'REEFER'), initial: '20GP', ...req }),
            f('owner', 'Owner / line'), f('freeDays', 'Free days', { type: 'number', initial: 7 }),
          ],
          (v) => post('/containers', v),
        ),
      ),
    ],
    'fleet-vehicles': [button('＋ Add Vehicle', () => newRecord('New vehicle', [f('regNo', 'Registration no.', req), ...VEHICLE], (v) => post('/vehicles', v)))],
    'fleet-drivers': [button('＋ Add Driver', () => newRecord('New driver', [...DRIVER, f('licenceNo', 'Licence no.', req)], (v) => post('/drivers', v)))],
    'fleet-fuel': [
      button('＋ Add Fuel Entry', () =>
        newRecord('New fuel entry', [f('vehicleId', 'Vehicle', { list: 'vehicles', ...req }), ...FUEL, f('isFullTank', 'Filled to full tank', { type: 'check', initial: true })], (v) => post('/fuel-logs', v)),
      ),
    ],
    'fleet-service': [
      button('＋ Add Service Job', () =>
        newRecord('New service job', [f('vehicleId', 'Vehicle', { list: 'vehicles', ...req }), ...SERVICE], (v, lines) => post('/vehicle-services', { ...v, lines }), {
          label: 'Parts and labour',
          fields: [
            f('lineType', 'Kind', { choices: pick('PART', 'LABOUR'), initial: 'LABOUR', ...req }), f('description', 'Description', req),
            f('itemId', 'Spare item', { list: 'items' }), f('qty', 'Quantity', { type: 'number', initial: 1, ...req }), f('rate', 'Rate (₹)', { type: 'number', ...req }),
          ],
        }),
      ),
    ],
    'fleet-documents': [
      button('＋ Add Document', () =>
        newRecord(
          'New vehicle document',
          [f('vehicleId', 'Vehicle', { list: 'vehicles', ...req }), f('docTypeCode', 'Document type', { list: 'doc-types', ...req }), ...VEHICLE_DOC],
          ({ vehicleId, ...v }) => post(`/vehicles/${String(vehicleId)}/documents`, v),
        ),
      ),
    ],
    'gate-in': [
      button('＋ New Inward Entry', () =>
        newRecord(
          'New inward entry',
          [f('supplierId', 'Supplier', { list: 'suppliers' }), f('partyName', 'Or party name'), ...VEHICLE_NO, f('challanRef', 'Challan / invoice no.'), f('purpose', 'Purpose')],
          async (v, lines) => {
            const pass = (await post<{ id: string }>('/gate-passes', { ...v, direction: 'IN', passType: 'INWARD_OTHER', lines })) as { id: string };
            await post(`/gate-passes/${pass.id}/enter`, {});
          },
          { label: 'Material', min: 1, fields: [f('description', 'Description', req), f('qty', 'Quantity', { type: 'number', ...req }), f('uom', 'Unit', { initial: 'NOS' })] },
        ),
      ),
    ],
    'gate-out': [button('＋ New Dispatch Pass', () => dispatchPass())],
    'gate-return': [button('＋ New Returnable Pass', () => gatePass('New returnable pass', 'RETURNABLE'))],
    'gate-nonreturn': [button('＋ New Non-Returnable Pass', () => gatePass('New non-returnable pass', 'NON_RETURNABLE'))],
    'ops-visitors': [
      button('＋ Pre-register Visitor', () =>
        newRecord(
          'New visitor',
          [...VISITOR.map((x) => (x.name === 'visitDate' ? { ...x, initial: today() } : x)), f('idLast4', 'ID: last 4 characters only')],
          (v) => post('/ops/visitors', v),
        ),
      ),
    ],
  };

  function trackingForm(shipmentId?: string): FormSpec {
    return newRecord(
      'Record tracking update',
      [
        ...(shipmentId ? [] : [f('shipmentId', 'Shipment', { list: 'shipments', ...req })]),
        f('milestone', 'Milestone', { choices: pick('LOADING', 'DISPATCHED', 'IN_TRANSIT', 'AT_HUB', 'REACHED', 'DELIVERED'), ...req }),
        f('location', 'Current location'), f('etaAt', 'Expected arrival', { type: 'datetime' }), f('delayMins', 'Delay (minutes)', { type: 'number' }), f('note', 'Note'),
      ],
      ({ shipmentId: chosen, ...v }) => post(`/shipments/${shipmentId ?? String(chosen)}/events`, v),
    );
  }

  /** The dispatch pass picks the material of posted deliveries that has not left the gate yet. */
  function dispatchPass(): FormSpec {
    return newRecord(
      'New dispatch pass',
      [
        f('dispatchLineId', 'Delivery line waiting to leave', { list: 'dispatch-lines', ...req }), f('qty', 'Quantity going out', { type: 'number', hint: 'Empty: all that is left' }),
        ...VEHICLE_NO, f('ewayBillNo', 'E-way bill no.', { hint: 'Required above ₹50,000' }), f('ewayVehicleNo', 'Vehicle no. on e-way bill'),
      ],
      async ({ dispatchLineId, qty, ...v }) => {
        const waiting = await get<{ dispatchLineId: string; dispatchId: string; itemId: string; itemName: string | null; dispatchedQty: number; gatedQty: number }[]>('/gate/pending-dispatch');
        const line = waiting.find((l) => l.dispatchLineId === dispatchLineId);
        if (!line) throw new Error('That delivery line has already left the gate.');
        await post('/gate-passes', {
          ...v,
          direction: 'OUT',
          passType: 'OUTWARD_DISPATCH',
          lines: [
            {
              dispatchId: line.dispatchId,
              dispatchLineId: line.dispatchLineId,
              itemId: line.itemId,
              description: line.itemName ?? 'Dispatch material',
              qty: qty ?? Number(line.dispatchedQty) - Number(line.gatedQty),
            },
          ],
        });
      },
    );
  }

  // ---------------------------------------------------------------- edit
  const editForm = (id: string, r?: V40Row): FormSpec => {
    const path = `/logistics/records/${pageId}/${id}`;
    const base = { title: `Edit ${page.edit} ${r?.number ?? ''}`.trim(), save: 'Save changes', done: 'Changes saved.' };
    if (pageId === 'log-transporters') {
      return {
        ...base,
        fields: TRANSPORTER,
        load: async () => {
          const t = (await get<Record<string, unknown>[]>('/transporters')).find((x) => x.id === id) ?? {};
          return { ...t, vehicleTypes: Array.isArray(t.vehicleTypes) ? t.vehicleTypes.join(', ') : '' };
        },
        submit: ({ vehicleTypes, ...v }) =>
          post(`/transporters/${id}/profile`, { ...Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)), vehicleTypes: types(vehicleTypes) }),
      };
    }
    const status: Record<string, Field> = {
      'log-routes': f('status', 'Status', { choices: pick('ACTIVE', 'INACTIVE'), ...req }),
      'fleet-vehicles': f('status', 'Status', { choices: pick('ACTIVE', 'MAINTENANCE', 'INACTIVE'), ...req }),
      'fleet-drivers': f('status', 'Status', { choices: pick('ACTIVE', 'ON_LEAVE', 'INACTIVE'), ...req }),
      'fleet-service': f('status', 'Status', { choices: pick('SCHEDULED', 'IN_PROGRESS', 'COMPLETED'), ...req }),
    };
    const fields: Record<string, Field[]> = {
      'log-routes': ROUTE,
      'log-shipments': SHIPMENT,
      'log-tracking': SHIPMENT,
      'log-pod': POD,
      'customer-receipts': POD,
      'container-track': [f('containerType', 'Type', req), f('owner', 'Owner / line'), f('freeDays', 'Free days', { type: 'number', ...req })],
      'fleet-vehicles': VEHICLE,
      'fleet-drivers': DRIVER,
      'fleet-fuel': FUEL,
      'fleet-service': SERVICE,
      'fleet-documents': VEHICLE_DOC,
      'gate-in': GATE_EDIT,
      'gate-out': GATE_EDIT,
      'gate-return': GATE_EDIT,
      'gate-nonreturn': GATE_EDIT,
      'ops-visitors': VISITOR,
    };
    return { ...base, fields: [...fields[pageId]!, ...(status[pageId] ? [status[pageId]] : [])], load: () => get(path), submit: (v) => patch(path, v) };
  };

  // ---------------------------------------------------------------- the steps of a record
  const rowExtra = (r: V40Row): ReactNode => {
    const id = recordOf(r);
    const status = r.status;
    const pass = (passes.data ?? []).find((p) => p.id === id);
    const approval = pass?.approvalStatus ?? '';
    const balance = (pass?.lines ?? []).reduce((sum, l) => sum + Number(l.balance_qty), 0);
    const step = (label: string, onClick: () => void, primary = false) => (
      <button key={label} type="button" className={primary ? 'btn sm primary' : 'btn sm'} onClick={onClick}>
        {label}
      </button>
    );
    const run = (path: string, done: string, body: unknown = {}) => void act.run(() => post(path, body), `${r.number} ${done}.`);
    const confirm = (label: string, text: string, path: string, done: string) => () =>
      setAsk({ title: `${label}: ${r.number}?`, text, action: label, yes: () => run(path, done) });
    const challan = () =>
      step('Challan', () => void act.run(async () => printFile(await download(`/gate-passes/${id}/print`)), `Challan of ${r.number} ready.`));
    const weigh = (path: string, field: 'weighOutKg', label: string) =>
      step(label, () => open(newRecord(`${label} ${r.number}`, [f(field, 'Weight (kg)', { type: 'number', ...req })], (v) => post(path, v))));
    const out: ReactNode[] = [];

    if (pageId === 'log-transporters' && actions.edit) {
      out.push(
        step('Add lane', () =>
          open(newRecord(`Add lane for ${r.number}`, [f('routeId', 'Route', { list: 'routes', ...req }), f('vehicleType', 'Vehicle type', req)], (v) => post(`/transporters/${id}/lanes`, v))),
        ),
      );
    }
    if (pageId === 'log-shipments' && actions.edit && (status === 'PLANNED' || status === 'LOADING')) {
      out.push(
        step('Allocate', () =>
          open(
            newRecord(
              `Allocate ${r.number}`,
              [f('transporterId', 'Transporter', { list: 'transporters' }), f('vehicleId', 'Own vehicle', { list: 'vehicles' }), f('driverId', 'Driver', { list: 'drivers' }), f('hiredVehicleNo', 'Hired vehicle no.')],
              (v) => post(`/shipments/${id}/allocate`, v),
            ),
          ),
        ),
      );
    }
    if ((pageId === 'log-shipments' || pageId === 'log-tracking') && actions.add && !['CLOSED', 'CANCELLED'].includes(status)) {
      out.push(step('Update location', () => open(trackingForm(id))));
    }
    if ((pageId === 'log-pod' || pageId === 'customer-receipts') && actions.approve && status === 'Received') {
      out.push(step('Release billing', confirm('Release billing', 'Finance can raise the invoice for this delivery after this.', `/pods/${id}/release-billing`, 'released for billing'), true));
    }
    if (pageId === 'container-track' && actions.edit) {
      out.push(
        step('Movement', () =>
          open(
            newRecord(
              `Movement of ${r.number}`,
              [f('eventType', 'Event', { choices: pick('GATE_IN', 'STUFFED', 'GATE_OUT', 'DESTUFFED', 'EMPTY_RETURN'), ...req }), f('shipmentId', 'Shipment', { list: 'shipments' }), f('location', 'Location')],
              (v) => post(`/containers/${id}/movements`, v),
            ),
          ),
        ),
      );
    }
    if (pageId === 'fleet-vehicles' && actions.add) {
      out.push(
        step('Add document', () =>
          open(newRecord(`Add document of ${r.number}`, [f('docTypeCode', 'Document type', { list: 'doc-types', ...req }), ...VEHICLE_DOC], (v) => post(`/vehicles/${id}/documents`, v))),
        ),
      );
    }
    if (pageId === 'fleet-fuel' && actions.post && status === 'DRAFT') {
      out.push(step('Post', confirm('Post', 'The fuel cost goes to the accounts and the entry is locked.', `/fuel-logs/${id}/post`, 'posted'), true));
    }
    if (pageId === 'fleet-service' && actions.post && status !== 'POSTED' && status !== 'CANCELLED') {
      out.push(step('Post', confirm('Post', 'The service cost goes to the accounts and the job is locked.', `/vehicle-services/${id}/post`, 'posted'), true));
    }
    if (pageId === 'gate-in') {
      if (actions.edit && status === 'DRAFT') {
        out.push(step('Mark entry', () => open(newRecord(`Mark entry ${r.number}`, [f('weighInKg', 'Weigh-in (kg), if weighed', { type: 'number' })], (v) => post(`/gate-passes/${id}/enter`, v))), true));
      }
      if (actions.edit && status === 'INSIDE') {
        out.push(weigh(`/gate-passes/${id}/weigh`, 'weighOutKg', 'Weigh out'));
        out.push(step('Close exit', () => run(`/gate-passes/${id}/exit`, 'closed'), true));
      }
    }
    if (pageId === 'gate-out' || pageId === 'gate-return' || pageId === 'gate-nonreturn') {
      const waiting = status === 'DRAFT';
      if (actions.approve && approval === 'PENDING') out.push(step('Approve', () => run(`/gate-passes/${id}/approve`, 'approved'), true));
      if (actions.edit && waiting && approval === 'APPROVED') {
        out.push(step('Allow exit', confirm('Allow exit', 'The vehicle leaves the plant. The pass cannot be changed afterwards.', `/gate-passes/${id}/exit`, 'has left the gate'), true));
      }
      // the outward register has no approval column: its dispatch passes need none
      if (pageId === 'gate-out' && actions.edit && waiting) {
        out.push(weigh(`/gate-passes/${id}/weigh`, 'weighOutKg', 'Weigh'));
        out.push(step('Allow exit', confirm('Allow exit', 'The vehicle leaves the plant. The pass cannot be changed afterwards.', `/gate-passes/${id}/exit`, 'has left the gate'), true));
      }
      if (pageId === 'gate-return' && actions.edit && (status === 'EXITED' || status === 'CLOSED') && balance > 0) {
        out.push(step('Receive back', () => open(returnForm(id, r.number)), true));
      }
      out.push(challan());
    }
    if (pageId === 'ops-visitors' && actions.edit) {
      if (status === 'PRE_REGISTERED') {
        out.push(step('Approve', () => run(`/ops/visitors/${id}/approve`, 'approved'), true));
        out.push(step('Reject', confirm('Reject', 'The visitor will not be let in.', `/ops/visitors/${id}/reject`, 'rejected')));
      }
      if (status === 'APPROVED') {
        out.push(step('Check in', () => run('/ops/visitors/check-in', 'checked in', { id }), true));
        out.push(step('QR', () => void post<{ token: string }>(`/ops/visitors/${id}/qr`, {}).then((x) => setQr((x as { token: string }).token), (e: unknown) => act.setError(String((e as Error).message)))));
      }
      if (status === 'INSIDE') out.push(step('Check out', () => run(`/ops/visitors/${id}/check-out`, 'checked out'), true));
    }
    return <>{out}</>;
  };

  /** Material coming back: an inward pass for the vehicle, with the quantity received against each line. */
  function returnForm(passId: string, number: string): FormSpec {
    return {
      title: `Receive back against ${number}`,
      fields: [...VEHICLE_NO, f('qty', 'Quantity received', { type: 'number', hint: 'Empty: the whole balance' }), f('condition', 'Condition', { choices: pick('GOOD', 'REPAIRED', 'DAMAGED'), initial: 'GOOD', ...req })],
      save: 'Receive',
      done: `Return against ${number} recorded.`,
      submit: async ({ qty, condition, ...v }) => {
        const pass = await get<{ supplierId: string | null; partyName: string | null; lines: { id: string; description: string; balanceQty: number | string }[] }>(`/gate-passes/${passId}`);
        const open = pass.lines.filter((l) => Number(l.balanceQty) > 0);
        let left = qty === undefined ? open.reduce((s, l) => s + Number(l.balanceQty), 0) : Number(qty);
        const total = open.reduce((s, l) => s + Number(l.balanceQty), 0);
        if (left <= 0 || left > total) throw new Error(`Receive between 1 and ${total}.`);
        const returns = open.flatMap((l) => {
          const q = Math.min(left, Number(l.balanceQty));
          left -= q;
          return q > 0 ? [{ outLineId: l.id, qty: q, condition: String(condition), description: l.description }] : [];
        });
        const inward = (await post<{ id: string }>('/gate-passes', {
          ...v,
          direction: 'IN',
          passType: 'INWARD_RETURN',
          ...(pass.supplierId ? { supplierId: pass.supplierId } : {}),
          ...(pass.partyName ? { partyName: pass.partyName } : {}),
          lines: returns.map((x) => ({ description: x.description, qty: x.qty })),
        })) as { id: string };
        await post(`/gate-passes/${inward.id}/returns`, { returns: returns.map(({ description: _d, ...x }) => x) });
      },
    };
  }

  const tab = frame?.tabName ?? '';
  const rateCards = pageId === 'log-freight' && ((frame?.index ?? 0) === 0 || /^rate contracts$/i.test(tab));

  return (
    <WmsRegister
      pageId={pageId}
      title={page.title}
      sub={page.sub}
      actions={actions}
      add={ADD[pageId] ?? []}
      error={act.error}
      reloadKey={act.reloadKey}
      reload={act.reload}
      ownApprovals={pageId === 'ops-visitors'}
      onEdit={actions.edit && page.edit ? (id, row) => open(editForm(id, row)) : undefined}
      canEditRow={page.editable ?? (() => true)}
      rowExtra={rowExtra}
      above={
        rateCards ? (
          <RateCards
            reloadKey={act.reloadKey}
            canApprove={actions.approve}
            onApprove={(c) => void act.run(() => post(`/freight-rate-cards/${c.id}/approve`, {}), `${c.code} approved.`)}
          />
        ) : null
      }
    >
      {form ? (
        <FormPopup
          spec={form}
          onClose={() => setForm(null)}
          onSaved={(done) => {
            setForm(null);
            void act.run(() => Promise.resolve(), done);
          }}
        />
      ) : null}
      {ask ? (
        <Confirm
          title={ask.title}
          text={ask.text}
          action={ask.action}
          danger={false}
          onClose={() => setAsk(null)}
          onConfirm={() => {
            const yes = ask.yes;
            setAsk(null);
            yes();
          }}
        />
      ) : null}
      {qr ? (
        <Modal
          title="Gate QR code"
          size="sm"
          onClose={() => setQr(null)}
          footer={
            <button type="button" className="btn" onClick={() => setQr(null)}>
              Close
            </button>
          }
        >
          <p>Shown once. Give it to the visitor for the gate:</p>
          <p>
            <code>{qr}</code>
          </p>
        </Modal>
      ) : null}
    </WmsRegister>
  );
}
