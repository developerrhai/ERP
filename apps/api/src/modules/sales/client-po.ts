// Client PO Number as the second column of every order-related list. A record finds its Client PO through the chain it
// belongs to (quotation -> sales order -> dispatch -> invoice, purchase documents bought for the order, production,
// inspection, transport and the books). Record ids are UUIDs, so one look-up serves every list.
import { prisma } from '../../core/db/prisma';
import { query } from '../procurement/core';

/** Lists whose records can belong to a customer order. Other pages (HR, masters, set-up) have no Client PO. */
export const CLIENT_PO_PAGES: ReadonlySet<string> = new Set([
  'sales-quotations', 'sales-orders', 'sales-reservations', 'sales-delivery', 'sales-dispatch', 'sales-invoices', 'sales-collections', 'sales-returns',
  'mfg-orders', 'mfg-plan', 'mfg-mrp', 'mfg-material-issue', 'mfg-wip', 'mfg-fg', 'mfg-scrap', 'mfg-rework', 'mfg-costing', 'mfg-workorders',
  'qms-incoming', 'qms-process', 'qms-final', 'qms-inspections',
  'wms-pick', 'wms-packing', 'wms-putaway', 'log-shipments', 'log-tracking', 'log-pod', 'customer-receipts',
  'gate-in', 'gate-out', 'gate-return', 'gate-nonreturn',
  'fin-ar', 'fin-ap', 'fin-ageing', 'fin-creditnote', 'fin-debitnote',
  'tax-salesreg', 'tax-purchasereg', 'tax-einvoice', 'tax-eway',
  'scm-pr', 'scm-rfq', 'scm-vendorquote', 'scm-comparison', 'scm-po', 'scm-grn', 'scm-purchaseinvoice',
]);

export const CLIENT_PO_LABEL = 'Client PO No';
const EXISTING = /^(client|customer) po( (no\.?|number))?$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** (ref, po) of every record kind that can carry a Client PO; each branch keeps only the ids asked for ($1). */
const SQL = `
WITH so AS (SELECT id, customer_po_no AS po FROM sales_orders WHERE COALESCE(customer_po_no, '') <> ''),
mfg AS (
  SELECT m.id, COALESCE(NULLIF(m.customer_po_no, ''),
           (SELECT s.po FROM sales_order_lines l JOIN so s ON s.id = l.order_id WHERE l.id = m.so_line_id),
           (SELECT s.po FROM so s WHERE m.source_type = 'SALES_ORDER' AND s.id::text = m.source_id::text)) AS po
    FROM mfg_orders m),
purchase AS (
  SELECT p.id, COALESCE((SELECT s.po FROM so s WHERE s.id = p.sales_order_id), (SELECT g.po FROM mfg g WHERE g.id = p.mfg_order_id)) AS po
    FROM purchase_orders p),
grn AS (SELECT g.id, p.po FROM goods_receipts g JOIN purchase p ON p.id = g.po_id),
bill AS (
  SELECT i.id, i.journal_id, COALESCE((SELECT s.po FROM so s WHERE s.id = i.sales_order_id), (SELECT p.po FROM purchase p WHERE p.id = i.po_id)) AS po
    FROM purchase_invoices i),
invoice AS (SELECT i.id, i.journal_id, i.number, s.po FROM sales_invoices i JOIN so s ON s.id = i.order_id),
dispatch AS (SELECT d.id, d.number, s.po FROM sales_dispatches d JOIN so s ON s.id = d.order_id),
inspection AS (
  SELECT q.id, g.po FROM qms_inspections q JOIN goods_receipt_lines l ON q.source_type = 'GRN_LINE' AND l.id = q.source_id JOIN grn g ON g.id = l.grn_id
  UNION ALL
  SELECT q.id, m.po FROM qms_inspections q JOIN mfg_lots o ON q.source_type = 'MFG_LOT' AND o.id = q.source_id JOIN mfg m ON m.id = o.order_id),
found(ref, po) AS (
  SELECT id, po FROM so WHERE id = ANY($1::uuid[])
  UNION ALL SELECT l.id, s.po FROM sales_order_lines l JOIN so s ON s.id = l.order_id WHERE l.id = ANY($1::uuid[])
  UNION ALL SELECT q.id, COALESCE(s.po, NULLIF(q.customer_po_no, '')) FROM sales_quotations q
              LEFT JOIN sales_orders o ON o.quotation_id = q.id AND o.deleted_at IS NULL AND o.status <> 'Cancelled' LEFT JOIN so s ON s.id = o.id WHERE q.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM dispatch WHERE id = ANY($1::uuid[])
  UNION ALL SELECT l.id, d.po FROM sales_dispatch_lines l JOIN dispatch d ON d.id = l.dispatch_id WHERE l.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM invoice WHERE id = ANY($1::uuid[])
  UNION ALL SELECT l.id, i.po FROM sales_invoice_lines l JOIN invoice i ON i.id = l.invoice_id WHERE l.id = ANY($1::uuid[])
  UNION ALL SELECT r.id, i.po FROM sales_returns r JOIN invoice i ON i.id = r.invoice_id WHERE r.id = ANY($1::uuid[])
  UNION ALL SELECT a.receipt_id, i.po FROM sales_receipt_allocations a JOIN invoice i ON i.id = a.invoice_id WHERE a.receipt_id = ANY($1::uuid[])
  UNION ALL SELECT t.id, p.po FROM purchase_requisitions t
              CROSS JOIN LATERAL (SELECT COALESCE((SELECT s.po FROM so s WHERE s.id = t.sales_order_id), (SELECT g.po FROM mfg g WHERE g.id = t.mfg_order_id)) AS po) p WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, p.po FROM rfqs t
              CROSS JOIN LATERAL (SELECT COALESCE((SELECT s.po FROM so s WHERE s.id = t.sales_order_id), (SELECT g.po FROM mfg g WHERE g.id = t.mfg_order_id)) AS po) p WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, p.po FROM vendor_quotes t LEFT JOIN rfqs r ON r.id = t.rfq_id
              CROSS JOIN LATERAL (SELECT COALESCE((SELECT s.po FROM so s WHERE s.id = COALESCE(t.sales_order_id, r.sales_order_id)), (SELECT g.po FROM mfg g WHERE g.id = COALESCE(t.mfg_order_id, r.mfg_order_id))) AS po) p WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, p.po FROM vendor_comparisons t LEFT JOIN rfqs r ON r.id = t.rfq_id
              CROSS JOIN LATERAL (SELECT COALESCE((SELECT s.po FROM so s WHERE s.id = COALESCE(t.sales_order_id, r.sales_order_id)), (SELECT g.po FROM mfg g WHERE g.id = COALESCE(t.mfg_order_id, r.mfg_order_id))) AS po) p WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM purchase WHERE id = ANY($1::uuid[])
  UNION ALL SELECT l.id, p.po FROM purchase_order_lines l JOIN purchase p ON p.id = l.po_id WHERE l.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM grn WHERE id = ANY($1::uuid[])
  UNION ALL SELECT l.id, g.po FROM goods_receipt_lines l JOIN grn g ON g.id = l.grn_id WHERE l.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, g.po FROM putaway_tasks t JOIN grn g ON g.id = t.grn_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM bill WHERE id = ANY($1::uuid[])
  UNION ALL SELECT d.id, COALESCE(b.po, g.po) FROM debit_notes d LEFT JOIN bill b ON b.id = d.invoice_id LEFT JOIN grn g ON g.id = d.grn_id WHERE d.id = ANY($1::uuid[])
  UNION ALL SELECT o.id, i.po FROM open_items o JOIN invoice i ON i.journal_id = o.journal_id WHERE o.id = ANY($1::uuid[])
  UNION ALL SELECT o.id, b.po FROM open_items o JOIN bill b ON b.journal_id = o.journal_id WHERE o.id = ANY($1::uuid[])
  UNION ALL SELECT o.id, i.po FROM open_items o JOIN sales_returns r ON r.journal_id = o.journal_id JOIN invoice i ON i.id = r.invoice_id WHERE o.id = ANY($1::uuid[])
  UNION ALL SELECT n.id, i.po FROM credit_debit_notes n JOIN invoice i ON i.number = n.against_doc_no WHERE n.id = ANY($1::uuid[])
  UNION ALL SELECT x.id, i.po FROM tax_documents x JOIN invoice i ON i.journal_id = x.journal_id WHERE x.id = ANY($1::uuid[])
  UNION ALL SELECT x.id, b.po FROM tax_documents x JOIN bill b ON b.journal_id = x.journal_id WHERE x.id = ANY($1::uuid[])
  UNION ALL SELECT e.id, i.po FROM eway_bills e JOIN invoice i ON i.id = e.invoice_id WHERE e.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM mfg WHERE id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_order_materials t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_order_ops t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_order_moves t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_lots t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_production_receipts t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_scrap t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_rework t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT t.id, m.po FROM mfg_cost_sheets t JOIN mfg m ON m.id = t.order_id WHERE t.id = ANY($1::uuid[])
  UNION ALL SELECT id, po FROM inspection WHERE id = ANY($1::uuid[])
  UNION ALL SELECT r.id, q.po FROM qms_rejections r JOIN inspection q ON q.id = r.source_inspection_id WHERE r.id = ANY($1::uuid[])
  UNION ALL SELECT w.id, COALESCE(s.po, d.po) FROM pick_waves w
              LEFT JOIN sales_orders o ON o.number = w.reference LEFT JOIN so s ON s.id = o.id LEFT JOIN dispatch d ON d.number = w.reference WHERE w.id = ANY($1::uuid[])
  UNION ALL SELECT r.id, s.po FROM stock_reservations r JOIN sales_orders o ON o.number = r.demand_ref JOIN so s ON s.id = o.id WHERE r.id = ANY($1::uuid[])
  UNION ALL SELECT l.shipment_id, COALESCE(s.po, d.po) FROM shipment_lines l LEFT JOIN so s ON s.id = l.sales_order_id LEFT JOIN dispatch d ON d.id = l.dispatch_id WHERE l.shipment_id = ANY($1::uuid[])
  UNION ALL SELECT l.gate_pass_id, COALESCE(d.po, p.po) FROM gate_pass_lines l LEFT JOIN dispatch d ON d.id = l.dispatch_id LEFT JOIN purchase p ON p.id = l.po_id WHERE l.gate_pass_id = ANY($1::uuid[])
)
SELECT ref::text AS ref, string_agg(DISTINCT po, ', ' ORDER BY po) AS po FROM found WHERE po IS NOT NULL GROUP BY ref`;

/** Record id -> Client PO number(s). A record covering several orders lists them all. */
export async function clientPoOf(ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)))];
  if (wanted.length === 0) return new Map();
  const rows = await query(prisma, SQL, wanted);
  return new Map(rows.map((r) => [String(r.ref), String(r.po)]));
}

interface ListColumn {
  key: string;
  label: string;
  type: string;
  source: boolean;
}

/**
 * Makes the Client PO the second column of a list answer. A list that already shows it (Sales Orders) has that column
 * moved to second place; every other order-related list gets it added.
 */
export async function withClientPo<C extends ListColumn>(
  pageId: string,
  columns: C[],
  rows: Record<string, unknown>[],
): Promise<C[]> {
  if (!CLIENT_PO_PAGES.has(pageId) || columns.length === 0) return columns;
  const at = columns.findIndex((c) => EXISTING.test(c.label));
  let column: C;
  const rest = [...columns];
  if (at >= 0) {
    column = rest.splice(at, 1)[0]!;
  } else {
    const found = await clientPoOf(rows.flatMap((r) => [r.id as string, r.record_id as string]));
    for (const r of rows) r.client_po = found.get(String(r.record_id)) ?? found.get(String(r.id)) ?? null;
    column = { key: 'client_po', label: CLIENT_PO_LABEL, type: 'text', source: true } as C;
  }
  rest.splice(1, 0, column);
  return rest;
}
