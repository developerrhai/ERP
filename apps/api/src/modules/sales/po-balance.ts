// Client PO balance: how much of a sales order is still to be delivered, billed and paid, each falling from 100 % to 0 %
// as entries (dispatches, invoices, money) are posted against it. Short-closed quantity is not pending any more.
// Only posted entries count. The same formulas feed the Sales Orders list and the entry history of one order.
import { prisma } from '../../core/db/prisma';
import { query } from '../procurement/core';

/** The weight of one unit of an order line: its net rate, or 1 for a free line, so that mixed units can be added. */
const W = `(CASE WHEN l.rate * (1 - l.discount_pct / 100) > 0 THEN l.rate * (1 - l.discount_pct / 100) ELSE 1 END)`;

/** Order value that is still expected: the order total less the share that was short-closed. */
const openValue = (o: string): string =>
  `(${o}.grand_total * COALESCE((SELECT sum((l.qty - l.closed_qty) * ${W}) / NULLIF(sum(l.qty * ${W}), 0) FROM sales_order_lines l WHERE l.order_id = ${o}.id), 1))`;
const billed = (o: string): string =>
  `(SELECT COALESCE(sum(i.grand_total), 0) FROM sales_invoices i WHERE i.order_id = ${o}.id AND i.status = 'Posted' AND i.deleted_at IS NULL)`;
/** Received money, set-offs and return credits: all of them raise received_amount of the invoice. */
const received = (o: string): string =>
  `(SELECT COALESCE(sum(i.received_amount), 0) FROM sales_invoices i WHERE i.order_id = ${o}.id AND i.status = 'Posted' AND i.deleted_at IS NULL)`;
/** Pending share of `whole`, 0-100 with one decimal; less than one rupee left counts as done. */
const share = (whole: string, done: string): string =>
  `(CASE WHEN ${whole} <= 0 OR ${whole} - ${done} < 1 THEN 0 ELSE LEAST(100, round(100 * (${whole} - ${done}) / ${whole}, 1)) END)`;

export const deliveryPendingSql = (o: string): string =>
  `(SELECT CASE WHEN COALESCE(sum((l.qty - l.closed_qty) * ${W}), 0) <= 0 THEN 0
        ELSE round(100 * sum(GREATEST(l.qty - l.closed_qty - l.dispatched_qty, 0) * ${W}) / sum((l.qty - l.closed_qty) * ${W}), 1) END
      FROM sales_order_lines l WHERE l.order_id = ${o}.id)`;
export const billingPendingSql = (o: string): string => share(openValue(o), billed(o));
export const paymentPendingSql = (o: string): string => share(openValue(o), received(o));

export type EntryKind = 'Dispatch' | 'Invoice' | 'Receipt' | 'Set-off' | 'Adjustment' | 'Return credit' | 'Other settlement';

export interface PoEntry {
  date: string;
  kind: EntryKind;
  number: string;
  /** dispatch: value of the goods sent; invoice: invoice total; money: amount settled */
  amount: number;
  deliveryPending: number;
  billingPending: number;
  paymentPending: number;
}

export interface PoBalance {
  clientPo: string | null;
  orderNo: string;
  orderValue: number;
  deliveryPending: number;
  billingPending: number;
  paymentPending: number;
  billed: number;
  received: number;
  entries: PoEntry[];
}

const num = (v: unknown): number => Number(v ?? 0);
const pct = (whole: number, done: number): number =>
  whole <= 0 || whole - done < 1 ? 0 : Math.min(100, Math.round((1000 * (whole - done)) / whole) / 10);
/** Entries of one day follow the order of the work: goods, then bill, then money. */
const RANK: Record<EntryKind, number> = { Dispatch: 1, Invoice: 2, Receipt: 3, 'Set-off': 3, Adjustment: 3, 'Return credit': 3, 'Other settlement': 4 };

/** The balance of one sales order and every posted entry against it, oldest first. The caller checks access. */
export async function poBalance(orderId: string): Promise<PoBalance> {
  const head = (
    await query(
      prisma,
      `SELECT o.number, o.customer_po_no, ${openValue('o')}::text AS open_value, ${billed('o')}::text AS billed, ${received('o')}::text AS received,
              ${deliveryPendingSql('o')}::text AS delivery, ${billingPendingSql('o')}::text AS billing, ${paymentPendingSql('o')}::text AS payment,
              (SELECT COALESCE(sum((l.qty - l.closed_qty) * ${W}), 0) FROM sales_order_lines l WHERE l.order_id = o.id)::text AS goods
         FROM sales_orders o WHERE o.id = $1::uuid`,
      orderId,
    )
  )[0]!;
  // unpaginated: the dispatches, invoices and settlements of one order
  const rows = await query(
    prisma,
    `WITH inv AS (SELECT id, number, invoice_date, grand_total, received_amount FROM sales_invoices
                   WHERE order_id = $1::uuid AND status = 'Posted' AND deleted_at IS NULL)
     SELECT d.dispatch_date AS date, 'Dispatch' AS kind, d.number,
            (SELECT COALESCE(sum(dl.qty * ${W}), 0) FROM sales_dispatch_lines dl JOIN sales_order_lines l ON l.id = dl.order_line_id WHERE dl.dispatch_id = d.id) AS amount, NULL::uuid AS invoice_id
       FROM sales_dispatches d WHERE d.order_id = $1::uuid AND d.status = 'Posted' AND d.deleted_at IS NULL
     UNION ALL SELECT invoice_date, 'Invoice', number, grand_total, id FROM inv
     UNION ALL SELECT r.receipt_date, 'Receipt', r.number, a.amount, a.invoice_id
       FROM sales_receipt_allocations a JOIN sales_receipts r ON r.id = a.receipt_id AND r.status = 'Posted' JOIN inv ON inv.id = a.invoice_id
     UNION ALL SELECT p.adj_date, 'Set-off', p.number, l.amount, l.sales_invoice_id
       FROM party_adjustment_lines l JOIN party_adjustments p ON p.id = l.adjustment_id AND p.status = 'Posted' JOIN inv ON inv.id = l.sales_invoice_id
     UNION ALL SELECT a.created_at::date, 'Adjustment', 'Allocated in the books', k.amount, k.sales_invoice_id
       FROM allocation_invoice_links k JOIN allocations a ON a.id = k.allocation_id JOIN inv ON inv.id = k.sales_invoice_id
      WHERE NOT EXISTS (SELECT 1 FROM allocations x WHERE x.reverses_id = a.id)`,
    orderId,
  );
  // unpaginated: the posted returns against the invoices of one order
  const returns = await query(
    prisma,
    `SELECT s.return_date AS date, COALESCE(s.credit_note_no, s.number) AS number, s.grand_total AS amount, s.invoice_id
       FROM sales_returns s JOIN sales_invoices i ON i.id = s.invoice_id AND i.order_id = $1::uuid AND i.status = 'Posted'
      WHERE s.status = 'Posted' ORDER BY s.return_date, s.number`,
    orderId,
  );
  const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
  type Raw = { date: string; kind: EntryKind; number: string; amount: number; invoiceId: string | null };
  const raw: Raw[] = rows.map((r) => ({ date: day(r.date), kind: r.kind as EntryKind, number: String(r.number), amount: num(r.amount), invoiceId: r.invoice_id ? String(r.invoice_id) : null }));

  // What an invoice shows as received beyond receipts, set-offs and book entries is its return credit (and, if anything
  // is still left, another settlement), so the history always adds up to the invoice.
  const invoices = await query(
    prisma,
    `SELECT id::text, number, invoice_date, received_amount FROM sales_invoices WHERE order_id = $1::uuid AND status = 'Posted' AND deleted_at IS NULL ORDER BY invoice_date, number LIMIT 500`,
    orderId,
  );
  for (const i of invoices) {
    const id = String(i.id);
    let left = num(i.received_amount) - raw.filter((e) => e.invoiceId === id && e.kind !== 'Invoice').reduce((s, e) => s + e.amount, 0);
    for (const r of returns.filter((x) => String(x.invoice_id) === id)) {
      const take = Math.min(left, num(r.amount));
      if (take < 0.005) continue;
      raw.push({ date: day(r.date), kind: 'Return credit', number: String(r.number), amount: take, invoiceId: id });
      left -= take;
    }
    if (left >= 0.005) raw.push({ date: day(i.invoice_date), kind: 'Other settlement', number: String(i.number), amount: left, invoiceId: id });
  }
  raw.sort((a, b) => a.date.localeCompare(b.date) || RANK[a.kind] - RANK[b.kind] || a.number.localeCompare(b.number));

  const value = num(head.open_value);
  const goods = num(head.goods);
  let sent = 0;
  let invoiced = 0;
  let paid = 0;
  const entries: PoEntry[] = raw.map((e) => {
    if (e.kind === 'Dispatch') sent += e.amount;
    else if (e.kind === 'Invoice') invoiced += e.amount;
    else paid += e.amount;
    return {
      date: e.date,
      kind: e.kind,
      number: e.number,
      amount: Math.round(e.amount * 100) / 100,
      deliveryPending: goods <= 0 ? 0 : Math.max(0, Math.round((1000 * (goods - sent)) / goods) / 10),
      billingPending: pct(value, invoiced),
      paymentPending: pct(value, paid),
    };
  });
  return {
    clientPo: head.customer_po_no ? String(head.customer_po_no) : null,
    orderNo: String(head.number),
    orderValue: Math.round(value * 100) / 100,
    deliveryPending: num(head.delivery),
    billingPending: num(head.billing),
    paymentPending: num(head.payment),
    billed: num(head.billed),
    received: num(head.received),
    entries,
  };
}
