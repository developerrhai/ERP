// Starting points for the route builder: the client's swim-lane value stream (which plant does what) and the eight
// fabrication operations of the client flow report 1220. Loading one only fills the builder; nothing is saved.
import type { RouteStep, Unit } from '../../lib/routingApi';

interface Template {
  name: string;
  /** [process, client's plant number (null = choose), QC hold] */
  steps: [string, number | null, boolean][];
}

export const ROUTE_TEMPLATES: Template[] = [
  {
    name: 'Laser → Fabrication → Powder Coating',
    steps: [
      ['Laser Cutting', 2, false],
      ['Bending', 4, false],
      ['Welding', 4, false],
      ['Finishing', 4, false],
      ['In-Process Inspection', 4, true],
      ['Powder Coating', 1, false],
      ['Inspection, Packing & Dispatch', 1, true],
    ],
  },
  {
    name: 'Fabrication: 8 operations',
    steps: [
      ['Cutting', null, false],
      ['Rolling', null, false],
      ['Fit-Up', null, false],
      ['Welding', null, false],
      ['NDT', null, true],
      ['Machining', null, false],
      ['Assembly', null, false],
      ['Painting', null, false],
    ],
  },
];

/** A plant is matched by its number in the Unit Master ("Plant 4" / "Unit 4"); otherwise it is left to be chosen. */
export function templateSteps(t: Template, units: Unit[]): RouteStep[] {
  return t.steps.map(([processName, plant, qcRequired]) => ({
    unitId: (plant === null ? undefined : units.find((u) => new RegExp(`\\b(plant|unit)\\s*-?\\s*0?${plant}\\b`, 'i').test(`${u.code} ${u.name}`))?.id) ?? '',
    processName,
    departmentId: null,
    workCentreId: null,
    stdHours: null,
    qcRequired,
    approvalRequired: false,
  }));
}
