// apps/api/src/modules/service/routes.ts
// Service Router: /api/v1/service
import { Router } from 'express';
import type { Request, Response } from 'express';
import { authenticate, requirePasswordChanged } from '../../core/auth/authenticate';
import { resolveContext } from '../../core/context/resolve-context';
import { asyncHandler } from '../../core/http/async-handler';
import { callerOf } from '../inventory/routes-shared';
import { dataEnvelope } from '../../core/http/envelope';
import { prisma } from '../../core/db/prisma';
import { norm, query } from '../procurement/core';
import { ticketService } from './ticket-service';
import { visitService } from './visit-service';
import { amcService } from './amc-service';
import { warrantyService } from './warranty-service';
import { technicianService } from './technician-service';
import { z } from 'zod';
import { validate, validated } from '../../core/http/validate';
import { requirePageAction } from '../../core/rbac/access';
import { requireAnyPageAction } from '../../core/rbac/guards';

export const serviceRouter = Router();

// Middleware pipeline
serviceRouter.use(authenticate);
serviceRouter.use(requirePasswordChanged);
serviceRouter.use(resolveContext);
serviceRouter.use(dataEnvelope);

// ---------------------------------------------------------------------------- Tickets
serviceRouter.get(
  '/tickets',
  requireAnyPageAction(['service-tickets', 'service-requests'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { status, customerId, technicianId, priority, page, size } = req.query;
    const result = await ticketService.listTickets(caller, {
      status: typeof status === 'string' ? status : undefined,
      customerId: typeof customerId === 'string' ? customerId : undefined,
      technicianId: typeof technicianId === 'string' ? technicianId : undefined,
      priority: priority ? Number(priority) : undefined,
      page: page ? Number(page) : undefined,
      size: size ? Number(size) : undefined,
    });
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets',
  requireAnyPageAction(['service-tickets', 'service-requests'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await ticketService.createTicket(caller, req.body);
    res.status(201).json(result);
  }),
);

serviceRouter.get(
  '/tickets/:id',
  requireAnyPageAction(['service-tickets', 'service-requests'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await ticketService.getTicket(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/assign',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { technicianId } = req.body;
    const result = await ticketService.assignTicket(caller, req.params.id!, technicianId);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/auto-assign',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await ticketService.autoAssignTicket(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/respond',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await ticketService.respondTicket(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/pause',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { pauseStatus, reason } = req.body;
    const result = await ticketService.pauseTicket(caller, req.params.id!, pauseStatus, reason);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/resume',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await ticketService.resumeTicket(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/resolve',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { notes } = req.body;
    const result = await ticketService.resolveTicket(caller, req.params.id!, notes);
    res.json(result);
  }),
);

serviceRouter.post(
  '/tickets/:id/close',
  requireAnyPageAction(['service-tickets'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { rating } = req.body;
    const result = await ticketService.closeTicket(caller, req.params.id!, rating ? Number(rating) : undefined);
    res.json(result);
  }),
);

serviceRouter.get(
  '/tickets/:id/entitlement',
  requireAnyPageAction(['service-tickets', 'service-requests'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const t = await ticketService.getTicket(caller, req.params.id!);
    res.json({
      ticketId: t.id,
      ticketNo: t.ticketNo,
      entitlement: t.entitlement,
      amcContractId: t.amcContractId,
      warrantyId: t.warrantyId,
    });
  }),
);

// ---------------------------------------------------------------------------- Technicians & Board
serviceRouter.get(
  '/technicians',
  requireAnyPageAction(['service-technicians', 'service-tickets', 'service-visits'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await query(
      prisma,
      `SELECT tech.*, e.emp_code, e.first_name || ' ' || e.last_name AS name,
              e.mobile AS mobile_phone,
              COALESCE((
                SELECT COUNT(*)::int
                FROM service_tickets st
                WHERE st.assigned_technician_id = tech.id
                  AND st.status IN ('ASSIGNED', 'IN_PROGRESS')
              ), 0) AS open_jobs
       FROM technicians tech
       JOIN employees e ON e.id = tech.employee_id
       WHERE tech.active = true
       ORDER BY e.emp_code ASC`,
    );
    res.json(rows.map(norm));
  }),
);

serviceRouter.get(
  '/technicians/board',
  requireAnyPageAction(['service-technicians', 'service-tickets', 'service-visits'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const techRows = await query(
      prisma,
      `SELECT tech.*, e.emp_code, e.first_name || ' ' || e.last_name AS name
       FROM technicians tech
       JOIN employees e ON e.id = tech.employee_id
       WHERE tech.active = true`,
    );
    const tickets = await query(
      prisma,
      `SELECT t.*, c.name AS customer_name
       FROM service_tickets t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.status IN ('NEW', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'AWAITING_PARTS')
       ORDER BY t.priority ASC, t.created_at ASC`,
    );

    const lanes = techRows.map((tr) => {
      const tech = norm(tr);
      return {
        technician: tech,
        assignedTickets: tickets.filter((t) => t.assigned_technician_id === tech.id).map(norm),
      };
    });

    res.json({
      unassignedTickets: tickets.filter((t) => !t.assigned_technician_id).map(norm),
      lanes,
    });
  }),
);


const techBody = z
  .object({
    employeeId: z.string().uuid('Choose the employee.').optional(),
    territoryIds: z.array(z.string().uuid()).max(50).optional(),
    maxOpenJobs: z.number().int().min(1).max(50).optional(),
    vanWarehouseId: z.string().uuid().nullable().optional(),
    homeLat: z.number().min(-90).max(90).nullable().optional(),
    homeLng: z.number().min(-180).max(180).nullable().optional(),
    skills: z
      .array(z.object({ skillCode: z.string().trim().min(1).max(50), level: z.number().int().min(1).max(5) }).strict())
      .max(50)
      .optional(),
  })
  .strict();
const idParams = z.object({ id: z.string().uuid('Invalid id.') }).strict();

serviceRouter.get(
  '/technicians/employee-options',
  requirePageAction('service-technicians', 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    res.json(await technicianService.employeeOptions(callerOf(req)));
  }),
);

serviceRouter.post(
  '/technicians',
  requirePageAction('service-technicians', 'add'),
  validate({ body: techBody }),
  asyncHandler(async (req: Request, res: Response) => {
    res.status(201).json(await technicianService.create(callerOf(req), validated(res, 'body', techBody)));
  }),
);

serviceRouter.patch(
  '/technicians/:id',
  requirePageAction('service-technicians', 'edit'),
  validate({ params: idParams, body: techBody }),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = validated(res, 'params', idParams);
    res.json(await technicianService.update(callerOf(req), id, validated(res, 'body', techBody)));
  }),
);

serviceRouter.delete(
  '/technicians/:id',
  requirePageAction('service-technicians', 'delete'),
  validate({ params: idParams }),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = validated(res, 'params', idParams);
    res.json(await technicianService.deactivate(callerOf(req), id));
  }),
);

// ---------------------------------------------------------------------------- Visits
serviceRouter.get(
  '/visits',
  requireAnyPageAction(['service-visits'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { technicianId, date, status } = req.query;
    const rows = await visitService.listVisits(caller, {
      technicianId: typeof technicianId === 'string' ? technicianId : undefined,
      date: typeof date === 'string' ? date : undefined,
      status: typeof status === 'string' ? status : undefined,
    });
    res.json(rows);
  }),
);

serviceRouter.post(
  '/visits',
  requireAnyPageAction(['service-visits'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.createVisit(caller, req.body);
    res.status(201).json(result);
  }),
);

serviceRouter.get(
  '/visits/:id',
  requireAnyPageAction(['service-visits'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.getVisit(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/visits/:id/start-travel',
  requireAnyPageAction(['service-visits'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.startTravel(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/visits/:id/check-in',
  requireAnyPageAction(['service-visits'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.checkIn(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

serviceRouter.post(
  '/visits/:id/checklist',
  requireAnyPageAction(['service-visits'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.saveChecklist(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

serviceRouter.post(
  '/visits/:id/spares',
  requireAnyPageAction(['service-visits'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.issueSpares(caller, req.params.id!, req.body);
    res.status(201).json(result);
  }),
);

serviceRouter.post(
  '/visits/:id/consume-spares',
  requireAnyPageAction(['service-visits'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { issueId, lines } = req.body;
    const result = await visitService.consumeSpares(caller, issueId, { lines });
    res.json(result);
  }),
);

serviceRouter.post(
  '/visits/:id/sign',
  requireAnyPageAction(['service-visits'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.signAndComplete(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

serviceRouter.get(
  '/visits/:id/report.pdf',
  requireAnyPageAction(['service-visits'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await visitService.getReportPdf(caller, req.params.id!);
    res.json(result);
  }),
);

// ---------------------------------------------------------------------------- AMC
serviceRouter.get(
  '/amc-contracts',
  requireAnyPageAction(['service-amc'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { customerId, status, page, size } = req.query;
    const result = await amcService.listContracts(caller, {
      customerId: typeof customerId === 'string' ? customerId : undefined,
      status: typeof status === 'string' ? status : undefined,
      page: page ? Number(page) : undefined,
      size: size ? Number(size) : undefined,
    });
    res.json(result);
  }),
);

serviceRouter.post(
  '/amc-contracts',
  requireAnyPageAction(['service-amc'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await amcService.createContract(caller, req.body);
    res.status(201).json(result);
  }),
);

serviceRouter.get(
  '/amc-contracts/:id',
  requireAnyPageAction(['service-amc'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await amcService.getContract(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/amc-contracts/:id/approve',
  requireAnyPageAction(['service-amc'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await amcService.approveContract(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/amc-contracts/:id/activate',
  requireAnyPageAction(['service-amc'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await amcService.activateContract(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/amc-contracts/:id/recognise-revenue',
  requireAnyPageAction(['service-amc'], 'post'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { period } = req.body;
    const result = await amcService.recogniseRevenue(caller, req.params.id!, period);
    res.json(result);
  }),
);

serviceRouter.get(
  '/amc-contracts/:id/profitability',
  requireAnyPageAction(['service-amc'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await amcService.getProfitability(caller, req.params.id!);
    res.json(result);
  }),
);

// ---------------------------------------------------------------------------- Warranties & Claims
serviceRouter.get(
  '/warranties/check',
  requireAnyPageAction(['service-warranty', 'service-claims', 'service-tickets'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { serial, date } = req.query;
    if (typeof serial !== 'string') {
      res.status(400).json({ error: 'serial query parameter required' });
      return;
    }
    const result = await warrantyService.checkWarranty(caller, serial, typeof date === 'string' ? date : undefined);
    res.json(result);
  }),
);

serviceRouter.get(
  '/warranties',
  requireAnyPageAction(['service-warranty', 'service-claims'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { customerId, status, page, size } = req.query;
    const result = await warrantyService.listWarranties(caller, {
      customerId: typeof customerId === 'string' ? customerId : undefined,
      status: typeof status === 'string' ? status : undefined,
      page: page ? Number(page) : undefined,
      size: size ? Number(size) : undefined,
    });
    res.json(result);
  }),
);

serviceRouter.post(
  '/warranties',
  requireAnyPageAction(['service-warranty'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await warrantyService.registerWarranty(caller, req.body);
    res.status(201).json(result);
  }),
);


const termBody = z
  .object({
    code: z.string().trim().min(1).max(50),
    name: z.string().trim().min(1).max(100),
    months: z.number().int().min(1).max(240),
    itemId: z.string().uuid().optional(),
    itemCategory: z.string().trim().max(50).optional(),
    startBasis: z.enum(['INVOICE', 'DELIVERY', 'INSTALLATION']).optional(),
    coverage: z.enum(['PARTS', 'LABOUR', 'PARTS_AND_LABOUR']).optional(),
    exclusions: z.string().trim().max(2000).optional(),
  })
  .strict();

serviceRouter.get(
  '/warranty-terms',
  requirePageAction('service-warranty', 'view'),
  asyncHandler(async (_req: Request, res: Response) => {
    res.json(await warrantyService.listTerms());
  }),
);

serviceRouter.post(
  '/warranty-terms',
  requirePageAction('service-warranty', 'add'),
  validate({ body: termBody }),
  asyncHandler(async (req: Request, res: Response) => {
    res.status(201).json(await warrantyService.createTerm(callerOf(req), validated(res, 'body', termBody)));
  }),
);

serviceRouter.get(
  '/warranty-claims',
  requireAnyPageAction(['service-claims', 'service-warranty'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { customerId, status } = req.query;
    const rows = await warrantyService.listClaims(caller, {
      customerId: typeof customerId === 'string' ? customerId : undefined,
      status: typeof status === 'string' ? status : undefined,
    });
    res.json(rows);
  }),
);

serviceRouter.post(
  '/warranty-claims',
  requireAnyPageAction(['service-claims', 'service-warranty'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await warrantyService.createClaim(caller, req.body);
    res.status(201).json(result);
  }),
);

serviceRouter.get(
  '/warranty-claims/:id',
  requireAnyPageAction(['service-claims', 'service-warranty'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await warrantyService.getClaim(caller, req.params.id!);
    res.json(result);
  }),
);

serviceRouter.post(
  '/warranty-claims/:id/inspect',
  requireAnyPageAction(['service-claims', 'service-warranty'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await warrantyService.inspectClaim(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

serviceRouter.post(
  '/warranty-claims/:id/claim-supplier',
  requireAnyPageAction(['service-claims', 'service-warranty'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await warrantyService.claimSupplier(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

serviceRouter.post(
  '/warranty-claims/:id/settle',
  requireAnyPageAction(['service-claims', 'service-warranty'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await warrantyService.settleSupplierClaim(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

serviceRouter.get(
  '/service-history',
  requireAnyPageAction(['service-history', 'service-tickets', 'service-warranty'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { serialNumberId, customerId } = req.query;
    const rows = await warrantyService.getServiceHistory(caller, {
      serialNumberId: typeof serialNumberId === 'string' ? serialNumberId : undefined,
      customerId: typeof customerId === 'string' ? customerId : undefined,
    });
    res.json(rows);
  }),
);

