// CRM / Sales SRS 2.3 and 2.5: the BOM and costing of a quotation, and "Project Creation" from the customer's PO with
// its CONWIP card (format SAI/CONWIP/01). Mounted inside the sales router, which already checks the login.
import { notifyProjectCreated } from './project-handoff';
import type { Request, RequestHandler, Response, Router } from 'express';
import { z } from 'zod';
import { recordAudit } from '../../core/audit/audit-service';
import { prisma } from '../../core/db/prisma';
import { asyncHandler } from '../../core/http/async-handler';
import { Errors } from '../../core/http/errors';
import { validate, validated } from '../../core/http/validate';
import { NumberingService } from '../../core/numbering/numbering-service';
import { accessUserOf, can, requirePageAction } from '../../core/rbac/access';
import { callerOf, uuid } from '../inventory/routes-shared';
import { query, todayIst } from '../procurement/core';
import type { Row } from '../procurement/core';
import type { Caller } from '../records/service';
import { costOf, type BomRow, type Rates } from './costing';
import { orderCrud, quotationCrud } from './docs-service';

const S = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

const text = z.string().trim().max(200).optional();
const bomRow = z
  .object({
    level: text, partNo: text, rev: text, partName: text, materialGrade: text, equivalentGrade: text, matlType: text,
    thk: text, wdt: text, lgt: text, od: text, id: text, qty: text, unitWt: text, totalWt: text, paintArea: text,
    scope: text, rmRate: text, pathLength: text, startPoints: text, drills: text, taps: text, buffing: text,
    hardware: text, machining: text, otherProcess: text,
  })
  .strict();
const amount = z.coerce.number().min(0).max(1e7);
const rates = z
  .object({
    wastagePct: amount, rmRate: amount, scrapRate: amount, laserRate: amount, drillRate: amount, tapRate: amount,
    cuttingRate: amount, bendingRate: amount, fabricationRate: amount, paintingRate: amount, overheadPct: amount,
    profitPct: amount, iccPct: amount, packingPct: amount, assemblyPct: amount,
  })
  .strict();
const costingBody = z
  .object({
    profileName: z.string().trim().min(1).max(80),
    rates,
    rows: z.array(bomRow).min(1, 'Add at least one part to the BOM.').max(1000),
    transport: z.coerce.number().min(0).max(1e9).default(0),
  })
  .strict();
const profileBody = z.object({ name: z.string().trim().min(2).max(80), rates }).strict();
const lineParams = z.object({ id: uuid, lineNo: z.coerce.number().int().min(1).max(1000) }).strict();
const idParams = z.object({ id: uuid }).strict();
const CARD_KEYS = [
  'date', 'projectName', 'drawingNo', 'partDescription', 'scheduledDelivery', 'leadTime', 'startAt', 'endAt',
  'preFab', 'fab', 'postFab', 'teamLeader', 'teamMembers', 'manDays', 'qcRemark',
] as const;
const cardBody = z
  .object({ data: z.object(Object.fromEntries(CARD_KEYS.map((k) => [k, z.string().max(2000).optional()]))).strict() })
  .strict();

const costingRow = (r: Row) => ({
  lineNo: Number(r.line_no),
  profileName: S(r.profile_name),
  rates: r.rates as Rates,
  rows: r.rows as BomRow[],
  transport: Number((r.totals as { transport?: number }).transport ?? 0),
  totals: r.totals,
});

async function costingSheet(caller: Caller, quotationId: string) {
  // the quotation read applies the caller's plant and own-record rules
  const q = await quotationCrud.get(caller, quotationId);
  const enquiry = (
    await query(prisma, `SELECT id::text AS id, number FROM sales_enquiries WHERE quotation_id = $1::uuid AND deleted_at IS NULL LIMIT 1`, quotationId)
  )[0];
  const saved = await query(prisma, `SELECT * FROM quotation_costings WHERE quotation_id = $1::uuid ORDER BY line_no`, quotationId);
  const profiles = await query(prisma, `SELECT id::text AS id, name, rates, is_default AS "isDefault" FROM costing_profiles ORDER BY is_default DESC, name`);
  return {
    quotation: {
      id: quotationId,
      number: q.number ?? null,
      status: S(q.status),
      lines: (q.lines as Row[]).map((l, i) => ({ lineNo: Number(l.lineNo ?? i + 1), description: S(l.description), qty: S(l.qty), rate: S(l.rate) })),
    },
    enquiry: enquiry ? { id: S(enquiry.id), number: S(enquiry.number) } : null,
    costings: saved.map(costingRow),
    profiles,
  };
}

/** The project of a customer PO, with what the CONWIP card shows about it. */
async function cardOf(caller: Caller, projectId: string) {
  const p = (
    await query(
      prisma,
      `SELECT p.id::text AS id, p.code, p.name, p.status, p.unit_id::text AS unit_id, c.name AS customer,
              so.id::text AS order_id, so.number AS order_no, so.customer_po_no, so.delivery_date::text AS delivery_date, so.quotation_id::text AS quotation_id
         FROM projects p LEFT JOIN customers c ON c.id = p.customer_id
         LEFT JOIN LATERAL (SELECT * FROM sales_orders o WHERE o.project_id = p.id AND o.deleted_at IS NULL AND o.status <> 'Cancelled' ORDER BY o.created_at LIMIT 1) so ON true
        WHERE p.id = $1::uuid`,
      projectId,
    )
  )[0];
  if (!p || !caller.ctx.unitIds.includes(S(p.unit_id))) throw Errors.notFound('Project not found.');
  const enquiry = (
    await query(prisma, `SELECT id::text AS id, number FROM sales_enquiries WHERE project_id = $1::uuid AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, projectId)
  )[0];
  const saved = (await query(prisma, `SELECT data FROM conwip_cards WHERE project_id = $1::uuid`, projectId))[0];
  // until the card is saved it starts from what the order and the costing already say
  const first = p.quotation_id
    ? ((await query(prisma, `SELECT rows FROM quotation_costings WHERE quotation_id = $1::uuid ORDER BY line_no LIMIT 1`, S(p.quotation_id)))[0]?.rows as BomRow[] | undefined)?.[0]
    : undefined;
  const parts = p.order_id
    ? await query(prisma, `SELECT COALESCE(NULLIF(l.description, ''), i.name) AS name FROM sales_order_lines l JOIN items i ON i.id = l.item_id WHERE l.order_id = $1::uuid ORDER BY l.line_no LIMIT 10`, S(p.order_id))
    : [];
  return {
    project: { id: S(p.id), code: S(p.code), name: S(p.name), status: S(p.status), customer: p.customer ? S(p.customer) : null, orderNo: p.order_no ? S(p.order_no) : null, customerPoNo: p.customer_po_no ? S(p.customer_po_no) : null },
    enquiry: enquiry ? { id: S(enquiry.id), number: S(enquiry.number) } : null,
    data: (saved?.data as Record<string, string>) ?? {
      date: todayIst(),
      projectName: S(p.name),
      drawingNo: [first?.partNo, first?.rev ? `Rev ${first.rev}` : ''].filter(Boolean).join(' '),
      partDescription: parts.map((x) => S(x.name)).join(', '),
      scheduledDelivery: S(p.delivery_date),
    },
  };
}

export function mountHandoverRoutes(router: Router): void {
  const h = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
    asyncHandler(fn as (req: Request, res: Response) => Promise<void>);
  const g = (page: string, action: 'view' | 'add' | 'edit'): RequestHandler => requirePageAction(page, action);
  /** The CONWIP card travels with the job: Sales, Projects and Production planning may all open it. */
  const cardAccess = (action: 'view' | 'edit'): RequestHandler =>
    async (req, _res, next) => {
      try {
        const user = accessUserOf(callerOf(req).auth.user);
        for (const page of ['sales-projects', 'proj-projects', 'mfg-plan']) {
          if (await can(user, page, action)) return next();
        }
        next(Errors.forbidden());
      } catch (err) {
        next(err);
      }
    };

  // ---- BOM and costing --------------------------------------------------------------------------------------
  router.get(
    '/sales/quotations/:id/costing',
    g('sales-quotations', 'view'),
    validate({ params: idParams }),
    h(async (req, res) => res.json({ data: await costingSheet(callerOf(req), validated(res, 'params', idParams).id) })),
  );
  router.put(
    '/sales/quotations/:id/costing/:lineNo',
    g('sales-quotations', 'edit'),
    validate({ params: lineParams, body: costingBody }),
    h(async (req, res) => {
      const caller = callerOf(req);
      const { id, lineNo } = validated(res, 'params', lineParams);
      const b = validated(res, 'body', costingBody);
      const q = await quotationCrud.get(caller, id);
      if (!(q.lines as Row[]).some((l, i) => Number(l.lineNo ?? i + 1) === lineNo))
        throw Errors.validation({ lineNo: 'The quotation has no such line.' });
      const totals = costOf(b.rows as BomRow[], b.rates, b.transport);
      const saved = await query(
        prisma,
        `INSERT INTO quotation_costings (quotation_id, line_no, profile_name, rates, rows, totals, updated_by_id)
         VALUES ($1::uuid, $2::int, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::uuid)
         ON CONFLICT (quotation_id, line_no) DO UPDATE SET profile_name = EXCLUDED.profile_name, rates = EXCLUDED.rates,
           rows = EXCLUDED.rows, totals = EXCLUDED.totals, updated_at = now(), updated_by_id = EXCLUDED.updated_by_id
         RETURNING *`,
        id, lineNo, b.profileName, JSON.stringify(b.rates), JSON.stringify(b.rows), JSON.stringify(totals), caller.auth.userId,
      );
      await recordAudit({ action: 'quotation.costing_saved', actorId: caller.auth.userId, targetType: 'sales_quotation', targetId: id, meta: caller.meta, detail: { pageId: 'sales-quotations', code: S(q.number), lineNo, final: totals.final } });
      res.json({ data: costingRow(saved[0]!) });
    }),
  );
  /** Puts the saved cost on the quotation line: rate = quoted cost, "our cost per unit" = the same without profit. */
  router.post(
    '/sales/quotations/:id/costing/:lineNo/apply',
    g('sales-quotations', 'edit'),
    validate({ params: lineParams }),
    h(async (req, res) => {
      const caller = callerOf(req);
      const { id, lineNo } = validated(res, 'params', lineParams);
      const saved = (await query(prisma, `SELECT totals FROM quotation_costings WHERE quotation_id = $1::uuid AND line_no = $2::int`, id, lineNo))[0];
      if (!saved) throw Errors.conflict('Save the costing of this line first.');
      const t = saved.totals as { final: number; profit: number };
      if (!(t.final > 0)) throw Errors.conflict('The costing comes to zero: enter the weights and rates first.');
      const q = await quotationCrud.get(caller, id);
      // the normal edit path: only a Draft / Rejected quotation can change, and totals and GST are worked out again
      await quotationCrud.update(caller, id, Number(q.version), {
        header: {},
        lines: (q.lines as Row[]).map((l, i) => {
          const mine = Number(l.lineNo ?? i + 1) === lineNo;
          return {
            itemId: l.itemId, description: l.description, partNo: l.partNo, hsnSac: l.hsnSac, qty: l.qty, uom: l.uom,
            discountPct: l.discountPct, gstPct: l.gstPct, costBreakup: l.costBreakup, leadDays: l.leadDays,
            rate: mine ? t.final.toFixed(2) : l.rate,
            unitCost: mine ? (t.final - t.profit).toFixed(2) : l.unitCost,
          };
        }),
      });
      res.json({ data: { rate: t.final.toFixed(2) } });
    }),
  );
  router.put(
    '/sales/costing-profiles',
    g('sales-quotations', 'edit'),
    validate({ body: profileBody }),
    h(async (req, res) => {
      const b = validated(res, 'body', profileBody);
      const r = await query(
        prisma,
        `INSERT INTO costing_profiles (name, rates, updated_by_id) VALUES ($1, $2::jsonb, $3::uuid)
         ON CONFLICT (name) DO UPDATE SET rates = EXCLUDED.rates, updated_at = now(), updated_by_id = EXCLUDED.updated_by_id
         RETURNING id::text AS id, name, rates, is_default AS "isDefault"`,
        b.name, JSON.stringify(b.rates), callerOf(req).auth.userId,
      );
      res.json({ data: r[0] });
    }),
  );

  // ---- Project Creation and the CONWIP card ------------------------------------------------------------------
  router.get(
    '/sales/projects',
    g('sales-projects', 'view'),
    h(async (req, res) => {
      const caller = callerOf(req);
      const rows = await query(
        prisma,
        `SELECT o.id::text AS "orderId", o.number AS "orderNo", o.customer_po_no AS "customerPoNo", c.name AS "customerName", o.status AS "orderStatus",
                o.grand_total::text AS total, p.id::text AS "projectId", p.code AS "projectCode", p.name AS "projectName",
                EXISTS (SELECT 1 FROM conwip_cards k WHERE k.project_id = p.id) AS "cardSaved"
           FROM sales_orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN projects p ON p.id = o.project_id
          WHERE o.deleted_at IS NULL AND o.unit_id = ANY($1::uuid[]) AND (o.status = 'Approved' OR o.project_id IS NOT NULL) AND o.status <> 'Cancelled'
          ORDER BY (o.project_id IS NULL) DESC, o.created_at DESC LIMIT 500`,
        caller.ctx.unitIds,
      );
      res.json({ data: rows });
    }),
  );
  router.post(
    '/sales/orders/:id/project',
    g('sales-projects', 'add'),
    validate({ params: idParams, body: z.object({ name: z.string().trim().min(3, 'Name the project.').max(120) }).strict() }),
    h(async (req, res) => {
      const caller = callerOf(req);
      const { id } = validated(res, 'params', idParams);
      const { name } = req.body as { name: string };
      const order = await orderCrud.get(caller, id);
      if (order.status !== 'Approved') throw Errors.conflict('The customer PO must be approved before its project is created.');
      const made = await prisma.$transaction(async (tx) => {
        // lock the order so two clicks cannot make two projects
        const o = (await query(tx, `SELECT project_id::text AS project_id, unit_id::text AS unit_id, customer_id::text AS customer_id, quotation_id::text AS quotation_id, delivery_date::text AS delivery_date, grand_total::text AS total, number FROM sales_orders WHERE id = $1::uuid FOR UPDATE`, id))[0]!;
        if (o.project_id) throw Errors.conflict('This customer PO already has a project.');
        // a project started earlier from the RFQ or the quotation is the same job: link it, do not make another
        const earlier = o.quotation_id
          ? (await query(tx, `SELECT COALESCE(q.project_id, e.project_id)::text AS id FROM sales_quotations q LEFT JOIN sales_enquiries e ON e.quotation_id = q.id AND e.deleted_at IS NULL WHERE q.id = $1::uuid LIMIT 1`, S(o.quotation_id)))[0]?.id
          : null;
        let project: Row;
        if (earlier) {
          project = (await query(tx, `SELECT id::text AS id, code FROM projects WHERE id = $1::uuid`, S(earlier)))[0]!;
        } else {
          const code = await NumberingService.allocate(tx as never, { pageId: 'proj-projects', unitId: S(o.unit_id), fyId: caller.ctx.fyId, prefix: 'PRJ' });
          project = (
            await query(
              tx,
              `INSERT INTO projects (code, name, customer_id, unit_id, project_type, billing_method, contract_value, status, start_date, end_date, created_by_id)
               VALUES ($1, $2, $3::uuid, $4::uuid, 'CUSTOMER', 'FIXED_MILESTONE', $5::numeric, 'DRAFT', CURRENT_DATE, GREATEST(COALESCE($6::date, CURRENT_DATE + 180), CURRENT_DATE), $7::uuid)
               RETURNING id::text AS id, code`,
              code, name, S(o.customer_id), S(o.unit_id), S(o.total), o.delivery_date ?? null, caller.auth.userId,
            )
          )[0]!;
        }
        await query(tx, `UPDATE sales_orders SET project_id = $2::uuid WHERE id = $1::uuid RETURNING id`, id, S(project.id));
        if (o.quotation_id) {
          await query(tx, `UPDATE sales_quotations SET project_id = $2::uuid WHERE id = $1::uuid AND project_id IS NULL RETURNING id`, S(o.quotation_id), S(project.id));
          await query(tx, `UPDATE sales_enquiries SET project_id = $2::uuid WHERE quotation_id = $1::uuid AND project_id IS NULL RETURNING id`, S(o.quotation_id), S(project.id));
        }
        await recordAudit({ action: 'project.created_from_po', actorId: caller.auth.userId, targetType: 'Project', targetId: S(project.id), meta: caller.meta, detail: { pageId: 'proj-projects', code: S(project.code), unitId: S(o.unit_id), orderNo: S(o.number) } }, tx);
        return { id: S(project.id), code: S(project.code), unitId: S(o.unit_id), orderNo: S(o.number) };
      });
      // Engineering and PPC are told at the same moment (parallel hand-off); the Capacity Planning queue lists it at once
      await notifyProjectCreated(made, made.orderNo, made.unitId);
      res.status(201).json({ data: { id: made.id, code: made.code } });
    }),
  );
  router.get(
    '/sales/projects/:id/conwip',
    cardAccess('view'),
    validate({ params: idParams }),
    h(async (req, res) => res.json({ data: await cardOf(callerOf(req), validated(res, 'params', idParams).id) })),
  );
  router.put(
    '/sales/projects/:id/conwip',
    cardAccess('edit'),
    validate({ params: idParams, body: cardBody }),
    h(async (req, res) => {
      const caller = callerOf(req);
      const { id } = validated(res, 'params', idParams);
      const { data } = validated(res, 'body', cardBody);
      await cardOf(caller, id); // the plant check
      await query(
        prisma,
        `INSERT INTO conwip_cards (project_id, data, updated_by_id) VALUES ($1::uuid, $2::jsonb, $3::uuid)
         ON CONFLICT (project_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now(), updated_by_id = EXCLUDED.updated_by_id
         RETURNING project_id`,
        id, JSON.stringify(data), caller.auth.userId,
      );
      await recordAudit({ action: 'project.conwip_saved', actorId: caller.auth.userId, targetType: 'Project', targetId: id, meta: caller.meta, detail: { pageId: 'proj-projects' } });
      res.json({ data: await cardOf(caller, id) });
    }),
  );
}
