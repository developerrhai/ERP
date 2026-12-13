// BOM and costing of a quotation line (CRM / Sales SRS 2.3). The formulas are those of the client's quotation
// workbooks (Atlas, Sandvik, Wirtgen): material = gross weight x RM rate - wastage x scrap rate; process = laser,
// drilling, tapping, cutting, bending, fabrication, painting, machining; then overhead, profit, ICC, packing,
// assembly and transport. Every rate is data (costing_profiles), so it can be changed on the screen.

export interface Rates {
  wastagePct: number;
  rmRate: number;
  scrapRate: number;
  laserRate: number;
  drillRate: number;
  tapRate: number;
  cuttingRate: number;
  bendingRate: number;
  fabricationRate: number;
  paintingRate: number;
  overheadPct: number;
  profitPct: number;
  iccPct: number;
  packingPct: number;
  assemblyPct: number;
}

/** A BOM row as typed or read from the drawing: every value is text, a blank means "not given". */
export type BomRow = Partial<Record<
  | 'level' | 'partNo' | 'rev' | 'partName' | 'materialGrade' | 'equivalentGrade' | 'matlType' | 'thk' | 'wdt' | 'lgt'
  | 'od' | 'id' | 'qty' | 'unitWt' | 'totalWt' | 'paintArea' | 'scope'
  | 'rmRate' | 'pathLength' | 'startPoints' | 'drills' | 'taps' | 'buffing' | 'hardware' | 'machining' | 'otherProcess',
  string
>>;

export interface PartCost {
  netWt: number; wastageWt: number; grossWt: number; rmCost: number; scrap: number; material: number;
  laser: number; special: number; cutting: number; bending: number; fabrication: number; painting: number;
  machining: number; other: number; process: number; hardware: number; total: number;
}
export interface Totals {
  netWt: number; material: number; process: number; hardware: number; base: number; overhead: number; profit: number;
  icc: number; packing: number; assembly: number; transport: number; final: number; parts: PartCost[];
}

/** Steel, kg per cubic millimetre (the workbooks use 7.85 and 7.86 per 1000 cm3). */
const DENSITY = 7.85e-6;

const num = (v: string | undefined): number => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Net weight of the row: the total weight given, else unit weight x qty, else worked out from the sizes (mm). */
export function netWeight(row: BomRow): number {
  const qty = num(row.qty) || 1;
  if (num(row.totalWt)) return num(row.totalWt);
  if (num(row.unitWt)) return num(row.unitWt) * qty;
  const length = num(row.lgt);
  if (num(row.od) && length) return (Math.PI / 4) * (num(row.od) ** 2 - num(row.id) ** 2) * length * DENSITY * qty;
  return num(row.thk) * num(row.wdt) * length * DENSITY * qty;
}

export function partCost(row: BomRow, rates: Rates): PartCost {
  const qty = num(row.qty) || 1;
  // a part with a hardware / bought-out price is bought: it has no raw material or process of ours
  const hardware = num(row.hardware) * qty;
  const net = hardware ? 0 : netWeight(row);
  const wastageWt = (net * rates.wastagePct) / 100;
  const grossWt = net + wastageWt;
  const rmCost = grossWt * (num(row.rmRate) || rates.rmRate);
  const scrap = wastageWt * rates.scrapRate;
  const material = rmCost - scrap;
  const own = hardware ? 0 : 1;
  // laser: path length (mm) x thickness = cut area (sq.mm) x rate, plus each starting point at the thickness
  const laser = own * (num(row.pathLength) * num(row.thk) * qty * rates.laserRate + num(row.startPoints) * num(row.thk) * qty);
  const special = own * (num(row.drills) * rates.drillRate + num(row.taps) * rates.tapRate + num(row.buffing)) * qty;
  // sawing is charged by weight only where the part is not laser cut
  const cutting = num(row.pathLength) ? 0 : net * rates.cuttingRate;
  const bending = net * rates.bendingRate;
  const fabrication = net * rates.fabricationRate;
  const painting = net * rates.paintingRate;
  const machining = own * num(row.machining) * qty;
  const other = own * num(row.otherProcess) * qty;
  const process = laser + special + cutting + bending + fabrication + painting + machining + other;
  return {
    netWt: r3(net), wastageWt: r3(wastageWt), grossWt: r3(grossWt), rmCost: r2(rmCost), scrap: r2(scrap),
    material: r2(material), laser: r2(laser), special: r2(special), cutting: r2(cutting), bending: r2(bending),
    fabrication: r2(fabrication), painting: r2(painting), machining: r2(machining), other: r2(other),
    process: r2(process), hardware: r2(hardware), total: r2(material + process + hardware),
  };
}

export function costOf(rows: BomRow[], rates: Rates, transport: number): Totals {
  const parts = rows.map((row) => partCost(row, rates));
  const sum = (key: keyof PartCost): number => r2(parts.reduce((s, p) => s + p[key], 0));
  const material = sum('material');
  const process = sum('process');
  const hardware = sum('hardware');
  const base = r2(material + process + hardware);
  const overhead = r2(((process + hardware) * rates.overheadPct) / 100);
  const profit = r2((base * rates.profitPct) / 100);
  const icc = r2((material * rates.iccPct) / 100);
  const packing = r2((base * rates.packingPct) / 100);
  const assembly = r2((base * rates.assemblyPct) / 100);
  const move = r2(transport || 0);
  return {
    netWt: r3(parts.reduce((s, p) => s + p.netWt, 0)), material, process, hardware, base, overhead, profit, icc,
    packing, assembly, transport: move, final: r2(base + overhead + profit + icc + packing + assembly + move), parts,
  };
}
