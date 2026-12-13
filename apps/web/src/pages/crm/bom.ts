// The BOM grid's columns (the client's blue-header sheet) and reading rows into it that were copied from Excel.
import type { BomRow, Rates } from './crmApi';

export const BOM_COLUMNS: [key: keyof BomRow, label: string, width: number][] = [
  ['level', 'Level', 50], ['partNo', 'Part No.', 120], ['rev', 'Rev.', 50], ['partName', 'Part Name', 180],
  ['materialGrade', 'Material Grade', 110], ['equivalentGrade', 'Equivalent Matl Grade', 110], ['matlType', 'Matl Type', 90],
  ['thk', 'THK', 60], ['wdt', 'WDT', 70], ['lgt', 'LGT', 70], ['od', 'OD', 60], ['id', 'ID', 60], ['qty', 'Qty.', 55],
  ['unitWt', 'Unit Wt', 70], ['totalWt', 'Total Fin Wt', 80], ['paintArea', 'Painting Area (Sq.ft.)', 80], ['scope', 'SCOPE', 100],
];
export const COST_COLUMNS: [key: keyof BomRow, label: string][] = [
  ['rmRate', 'RM rate Rs/kg'], ['pathLength', 'Laser path mm'], ['startPoints', 'Start points'], ['drills', 'Drills'],
  ['taps', 'Taps'], ['buffing', 'Buffing Rs'], ['hardware', 'Hardware / BO Rs'], ['machining', 'Machining Rs'],
  ['otherProcess', 'Other process Rs'],
];
export const RATE_FIELDS: [key: keyof Rates, label: string][] = [
  ['wastagePct', 'Wastage %'], ['rmRate', 'RM rate Rs/kg'], ['scrapRate', 'Scrap rate Rs/kg'], ['laserRate', 'Laser Rs per sq.mm'],
  ['drillRate', 'Drilling Rs per hole'], ['tapRate', 'Tapping Rs per tap'], ['cuttingRate', 'Cutting Rs/kg'],
  ['bendingRate', 'Bending Rs/kg'], ['fabricationRate', 'Fabrication Rs/kg'], ['paintingRate', 'Blasting & painting Rs/kg'],
  ['overheadPct', 'Overhead %'], ['profitPct', 'Profit %'], ['iccPct', 'ICC %'], ['packingPct', 'Packing %'], ['assemblyPct', 'Assembly %'],
];

/** Heading words, as written in the client's sheets. The first pattern that matches wins. */
const HEADINGS: [key: keyof BomRow, pattern: RegExp][] = [
  ['level', /^(level|lvl)$/],
  ['partNo', /^(part|item|drg|drawing) ?(no|number|id|code)$|^part ?#$/],
  ['rev', /^(rev|revision)$/],
  ['partName', /^(part |item )?(name|description|desc)$|^description/],
  ['equivalentGrade', /^equivalent/],
  ['materialGrade', /^(material|matl|mat)( grade)?$|^raw material( as per dwg)?$|^grade$/],
  ['matlType', /^(matl|material|section) ?type$/],
  ['thk', /^(thk|thick|thickness)\b/],
  ['wdt', /^(wdt|width)\b/],
  ['lgt', /^(lgt|length|len)\b/],
  ['od', /^(od|outer dia(meter)?)$/],
  ['id', /^(id|inner dia(meter)?)$/],
  ['qty', /^(qty|quantity|nos?\.? off)\b/],
  ['totalWt', /^total( fin(ished)?)? (wt|weight)|^total finished weight/],
  ['unitWt', /^(unit |finshed |finished )?(wt|weight)\b/],
  ['paintArea', /^paint/],
  ['scope', /^scope$/],
];

const clean = (s: string): string => s.toLowerCase().replace(/[.:]/g, ' ').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
export const headingKey = (text: string): keyof BomRow | null => HEADINGS.find(([, re]) => re.test(clean(text)))?.[0] ?? null;

/** Rows pasted from Excel (tab separated) or a CSV, with their heading row. */
export function rowsFromText(text: string): BomRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const split = (l: string): string[] => (l.includes('\t') ? l.split('\t') : l.split(','));
  const at = lines.findIndex((l) => split(l).filter((c) => headingKey(c)).length >= 2);
  if (at < 0) return [];
  const keys = split(lines[at]!).map(headingKey);
  return lines
    .slice(at + 1)
    .map((l) => {
      const row: BomRow = {};
      split(l).forEach((v, i) => {
        const key = keys[i];
        if (key && v.trim()) row[key] = v.trim().slice(0, 200);
      });
      return row;
    })
    .filter((r) => r.partNo || r.partName);
}
