// Route table for /lookups: items (`view` on inv-items), warehouses (`view` on wms-warehouses, or a form that picks one)
// and payment terms (names only, for the sales forms). All
// after the unit / FY context is resolved. Strict query schemas; limit 1-50 (default 20).
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../../core/auth/authenticate';
import { requestMeta, requireAuth } from '../../../core/auth/auth-context';
import { resolveContext } from '../../../core/context/resolve-context';
import { prisma } from '../../../core/db/prisma';
import { asyncHandler } from '../../../core/http/async-handler';
import { Errors } from '../../../core/http/errors';
import { validate, validated } from '../../../core/http/validate';
import { accessUserOf, can } from '../../../core/rbac/access';
import { searchHsn } from '../../masters/current-gst';
import { lookupService } from './service';

const base = {
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};
const itemsQuery = z.object(base).strict();
/** `tax=true` adds the item's HSN / SAC code and today's GST %, which document lines fill themselves with. */
const itemLinesQuery = z.object({ ...base, tax: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }).strict();
const warehousesQuery = z
  .object({
    ...base,
    unitId: z.string().uuid('Invalid unit id.').optional(),
    any: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  })
  .strict();

/** Pages whose forms pick an item on a line: their users need the item list (code, name, unit only) even without the Inventory pages (WF-04). */
const ITEM_PICKER_PAGES = [
  'sales-quotations', 'sales-orders', 'sales-enquiries', 'sales-dispatch', 'sales-invoices',
  // Quality: inspection plans, inspection sheets and NCRs name the item they are about
  'qms-plans', 'qms-incoming', 'qms-process', 'qms-final', 'qms-supplier', 'qms-inspections', 'qms-ncr',
] as const;

const canPickItems = asyncHandler(async (req: Request, _res: Response, next) => {
  if (!req.auth) throw Errors.unauthenticated();
  const user = accessUserOf(req.auth);
  if (await can(user, 'inv-items', 'view')) return next();
  for (const page of ITEM_PICKER_PAGES) {
    if ((await can(user, page, 'add')) || (await can(user, page, 'edit'))) return next();
  }
  throw Errors.forbidden();
});

/** Pages whose forms pick a warehouse (sales return, spares of a maintenance job): their users need its code and name, not the Warehouse pages. */
const WAREHOUSE_PICKER_PAGES = ['sales-returns', 'maint-workorders', 'asset-maintenance'] as const;

const canPickWarehouses = asyncHandler(async (req: Request, res: Response, next) => {
  if (!req.auth) throw Errors.unauthenticated();
  const user = accessUserOf(req.auth);
  if (await can(user, 'wms-warehouses', 'view')) return next();
  for (const page of WAREHOUSE_PICKER_PAGES) {
    if ((await can(user, page, 'add')) || (await can(user, page, 'edit'))) {
      // only the form's own list: the plant in hand, never every plant at once
      res.locals.ownPlantOnly = true;
      return next();
    }
  }
  throw Errors.forbidden();
});

/** Sales forms that pick payment terms: their users need the code and name, not the System Setup pages. */
const TERM_PICKER_PAGES = ['sales-quotations', 'sales-orders'] as const;

const canPickTerms = asyncHandler(async (req: Request, _res: Response, next) => {
  if (!req.auth) throw Errors.unauthenticated();
  const user = accessUserOf(req.auth);
  if (await can(user, 'admin-settings', 'view')) return next();
  for (const page of TERM_PICKER_PAGES) {
    if ((await can(user, page, 'add')) || (await can(user, page, 'edit'))) return next();
  }
  throw Errors.forbidden();
});
/** Quality forms that name a customer (customer NCR, sheets, formats): their users need the code and name, not the customer master. */
const CUSTOMER_PICKER_PAGES = ['qms-customer-ncr', 'qms-templates', 'qms-final', 'qms-process', 'qms-incoming', 'qms-inspections', 'qms-plans', 'fin-creditnote'] as const;

const canPickCustomers = asyncHandler(async (req: Request, _res: Response, next) => {
  if (!req.auth) throw Errors.unauthenticated();
  const user = accessUserOf(req.auth);
  for (const page of CUSTOMER_PICKER_PAGES) {
    if ((await can(user, page, 'add')) || (await can(user, page, 'edit'))) return next();
  }
  throw Errors.forbidden();
});
const customersQuery = z.object({ q: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }).strict();
/** The Item Master picks the supplier of a raw material: code and name only, not the supplier master. */
const canPickSuppliers = asyncHandler(async (req: Request, _res: Response, next) => {
  if (!req.auth) throw Errors.unauthenticated();
  const user = accessUserOf(req.auth);
  if ((await can(user, 'inv-items', 'add')) || (await can(user, 'inv-items', 'edit'))) return next();
  throw Errors.forbidden();
});
const termsQuery = z.object({ page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(100).default(100) }).strict();

export function createLookupsRouter(): Router {
  const router = Router();
  router.use(authenticate, requirePasswordChanged, resolveContext);

  router.get(
    '/items',
    canPickItems,
    validate({ query: itemLinesQuery }),
    asyncHandler(async (_req: Request, res: Response) => {
      const query = validated(res, 'query', itemLinesQuery);
      res.json({ data: await lookupService.items(query) });
    }),
  );

  router.get(
    '/customers',
    canPickCustomers,
    validate({ query: customersQuery }),
    asyncHandler(async (_req: Request, res: Response) => {
      const { q, limit } = validated(res, 'query', customersQuery);
      const rows = await prisma.customer.findMany({
        where: {
          deletedAt: null,
          ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { code: { contains: q, mode: 'insensitive' as const } }] } : {}),
        },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
        take: limit,
      });
      res.json({ data: rows });
    }),
  );

  router.get(
    '/suppliers',
    canPickSuppliers,
    validate({ query: customersQuery }),
    asyncHandler(async (_req: Request, res: Response) => {
      const { q, limit } = validated(res, 'query', customersQuery);
      const rows = await prisma.supplier.findMany({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { code: { contains: q, mode: 'insensitive' as const } }] } : {}),
        },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
        take: limit,
      });
      res.json({ data: rows });
    }),
  );

  router.get(
    '/payment-terms',
    canPickTerms,
    validate({ query: termsQuery }),
    asyncHandler(async (_req: Request, res: Response) => {
      const q = validated(res, 'query', termsQuery);
      const rows = await prisma.paymentTerm.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
        skip: (q.page - 1) * q.size,
        take: q.size,
      });
      res.json({ data: rows });
    }),
  );

  router.get(
    '/hsn-sac',
    canPickItems,
    validate({ query: itemsQuery }),
    asyncHandler(async (_req: Request, res: Response) => {
      const query = validated(res, 'query', itemsQuery);
      res.json({ data: await searchHsn(query.q ?? '', query.limit) });
    }),
  );

  router.get(
    '/warehouses',
    canPickWarehouses,
    validate({ query: warehousesQuery }),
    asyncHandler(async (req: Request, res: Response) => {
      const query = validated(res, 'query', warehousesQuery);
      if (!req.ctx) throw Errors.unauthenticated();
      const caller = { auth: requireAuth(req), ctx: req.ctx, meta: requestMeta(req) };
      const asked = res.locals.ownPlantOnly === true ? { ...query, any: false } : query;
      res.json({ data: await lookupService.warehouses(caller, asked) });
    }),
  );
  return router;
}
