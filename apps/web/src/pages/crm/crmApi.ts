// CRM / Sales client: customer contact persons, quotation BOM & costing, and project creation with its CONWIP card.
import { api } from '../../lib/api';

export interface Contact {
  id: string;
  department: string | null;
  name: string;
  designation: string | null;
  mobile: string | null;
  email: string | null;
  isPrimary: boolean;
}
export type ContactInput = Omit<Contact, 'id' | 'isPrimary' | 'designation'> & { isPrimary?: boolean };

export interface BomRow {
  level?: string; partNo?: string; rev?: string; partName?: string; materialGrade?: string; equivalentGrade?: string;
  matlType?: string; thk?: string; wdt?: string; lgt?: string; od?: string; id?: string; qty?: string; unitWt?: string;
  totalWt?: string; paintArea?: string; scope?: string;
  /** costing inputs of the part */
  rmRate?: string; pathLength?: string; startPoints?: string; drills?: string; taps?: string; buffing?: string;
  hardware?: string; machining?: string; otherProcess?: string;
}
export interface Rates {
  wastagePct: number; rmRate: number; scrapRate: number; laserRate: number; drillRate: number; tapRate: number;
  cuttingRate: number; bendingRate: number; fabricationRate: number; paintingRate: number; overheadPct: number;
  profitPct: number; iccPct: number; packingPct: number; assemblyPct: number;
}
export interface Profile { id: string; name: string; rates: Rates; isDefault: boolean }
export interface PartCost {
  netWt: number; wastageWt: number; grossWt: number; rmCost: number; scrap: number; material: number;
  laser: number; special: number; cutting: number; bending: number; fabrication: number; painting: number;
  machining: number; other: number; process: number; hardware: number; total: number;
}
export interface Totals {
  netWt: number; material: number; process: number; hardware: number; base: number; overhead: number; profit: number;
  icc: number; packing: number; assembly: number; transport: number; final: number; parts: PartCost[];
}
export interface Costing {
  lineNo: number; profileName: string; rates: Rates; rows: BomRow[]; transport: number; totals: Totals;
}
export interface CostingSheet {
  quotation: { id: string; number: string | null; status: string; lines: { lineNo: number; description: string; qty: string; rate: string }[] };
  /** the RFQ this quotation came from, whose drawings the BOM is read from */
  enquiry: { id: string; number: string } | null;
  costings: Costing[];
  profiles: Profile[];
}

export interface ProjectRow {
  orderId: string; orderNo: string | null; customerPoNo: string | null; customerName: string; orderStatus: string;
  total: string; projectId: string | null; projectCode: string | null; projectName: string | null; cardSaved: boolean;
}
export type CardData = Record<string, string>;
export interface ConwipCard {
  project: { id: string; code: string; name: string; status: string; customer: string | null; orderNo: string | null; customerPoNo: string | null };
  enquiry: { id: string; number: string } | null;
  data: CardData;
}

export const crmApi = {
  addContact: (customerId: string, b: ContactInput) => api<Contact>(`/customers/${customerId}/contacts`, { method: 'POST', body: b }),
  updateContact: (customerId: string, id: string, b: ContactInput) => api<Contact>(`/customers/${customerId}/contacts/${id}`, { method: 'PUT', body: b }),
  deleteContact: (customerId: string, id: string) => api<{ id: string }>(`/customers/${customerId}/contacts/${id}`, { method: 'DELETE' }),
  contacts: (customerId: string) => api<{ contacts?: Contact[] }>(`/customers/${customerId}`).then((c) => c.contacts ?? []),
  costing: (quotationId: string) => api<CostingSheet>(`/sales/quotations/${quotationId}/costing`),
  saveCosting: (quotationId: string, lineNo: number, b: { profileName: string; rates: Rates; rows: BomRow[]; transport: number }) =>
    api<Costing>(`/sales/quotations/${quotationId}/costing/${lineNo}`, { method: 'PUT', body: b }),
  applyCosting: (quotationId: string, lineNo: number) =>
    api<{ rate: string }>(`/sales/quotations/${quotationId}/costing/${lineNo}/apply`, { method: 'POST', body: {} }),
  saveProfile: (name: string, rates: Rates) => api<Profile>('/sales/costing-profiles', { method: 'PUT', body: { name, rates } }),
  projectRows: () => api<ProjectRow[]>('/sales/projects'),
  createProject: (orderId: string, name: string) => api<{ id: string; code: string }>(`/sales/orders/${orderId}/project`, { method: 'POST', body: { name } }),
  card: (projectId: string) => api<ConwipCard>(`/sales/projects/${projectId}/conwip`),
  saveCard: (projectId: string, data: CardData) => api<ConwipCard>(`/sales/projects/${projectId}/conwip`, { method: 'PUT', body: { data } }),
};
