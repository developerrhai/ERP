// apps/api/src/modules/hr/routes.ts
// HRMS Router: /api/v1/hr
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../../core/auth/authenticate';
import { resolveContext } from '../../core/context/resolve-context';
import { asyncHandler } from '../../core/http/async-handler';
import { Errors } from '../../core/http/errors';
import { requirePageAction } from '../../core/rbac/access';
import { assertNotOwnRecord, canOnAny, requireAnyPageAction } from '../../core/rbac/guards';
import { prisma } from '../../core/db/prisma';
import { norm, query } from '../procurement/core';
import { callerOf } from '../inventory/routes-shared';
import type { Caller } from '../records/service';
import { employeeService } from './employee-service';
import { attendanceService } from './attendance-service';
import { leaveService } from './leave-service';
import { expenseService } from './expense-service';
import { recruitmentService } from './recruitment-service';
import { exitService } from './exit-service';
import { essService } from './ess-service';
import { istDate } from '../approvals/errors';

export const hrRouter = Router();

// Middleware pipeline
hrRouter.use(authenticate);
hrRouter.use(requirePasswordChanged);
hrRouter.use(resolveContext);

// ---------------------------------------------------------------------------- Self-service rules
const uuidText = z.string().uuid('Invalid id.');
const dayText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-30.');
const reasonBody = z.object({ reason: z.string().trim().min(10, 'Write the reason (at least 10 characters).').max(500) });
const leaveBody = z
  .object({
    employeeId: uuidText,
    leaveTypeId: uuidText,
    startDate: dayText,
    endDate: dayText,
    halfDayFirst: z.boolean().optional(),
    halfDayLast: z.boolean().optional(),
    reason: z.string().trim().min(1, 'Write the reason.').max(500),
    documentFileId: uuidText.nullable().optional(),
  })
  .refine((b) => b.endDate >= b.startDate, { message: 'The last day cannot be before the first day.', path: ['endDate'] });
const claimBody = z.object({
  employeeId: uuidText,
  unitId: uuidText,
  claimDate: dayText,
  title: z.string().trim().min(1, 'Give the claim a title.').max(150),
  description: z.string().max(500).optional(),
  lines: z
    .array(
      z.object({
        categoryId: uuidText,
        expenseDate: dayText,
        amount: z.coerce.number().positive('Enter an amount greater than 0.'),
        gstAmount: z.coerce.number().min(0).optional(),
        description: z.string().trim().min(1, 'Describe the expense.').max(300),
        receiptDocumentId: uuidText.nullable().optional(),
      }),
    )
    .min(1, 'At least one expense line is required.')
    .max(50),
});

function idOf(value: unknown, field: string): string {
  const parsed = uuidText.safeParse(value);
  if (!parsed.success) throw Errors.validation({ [field]: parsed.error.issues[0]?.message ?? 'Invalid id.' });
  return parsed.data;
}

async function myEmployeeId(caller: Caller): Promise<string | null> {
  const row = await essService.findMyProfile(caller);
  return row ? String(row.id) : null;
}

/** The caller's own employee record is always allowed; anybody else's needs the page right. */
async function ownOr(caller: Caller, employeeId: string, page: 'hr-leave' | 'hr-expense', action: 'view' | 'add' | 'submit'): Promise<void> {
  if (await canOnAny(caller.auth, [page], action)) return;
  if ((await myEmployeeId(caller)) === employeeId) return;
  throw Errors.forbidden('You can only do this for your own employee record.');
}

// ---------------------------------------------------------------------------- Employees
hrRouter.get(
  '/employees',
  requireAnyPageAction(['hr-employees','hr-leave','hr-attendance','hr-expense','pay-processing','pay-structure'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { q, unitId, department, status, page, size } = req.query;
    const result = await employeeService.list(caller, {
      q: typeof q === 'string' ? q : undefined,
      unitId: typeof unitId === 'string' ? unitId : undefined,
      department: typeof department === 'string' ? department : undefined,
      status: typeof status === 'string' ? status : undefined,
      page: page ? Number(page) : undefined,
      size: size ? Number(size) : undefined,
    });
    res.json({ data: result.rows, meta: { total: result.total } });
  }),
);

// Which login belongs to an employee (declared before '/employees/:id' so the word is not read as an id).
hrRouter.get(
  '/employees/login-options',
  requireAnyPageAction(['hr-employees'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const forEmployee = typeof req.query.employeeId === 'string' ? idOf(req.query.employeeId, 'employeeId') : '00000000-0000-0000-0000-000000000000';
    res.json({ data: await employeeService.loginOptions(forEmployee) });
  }),
);

hrRouter.put(
  '/employees/:id/login',
  requireAnyPageAction(['hr-employees'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const { userId } = z.object({ userId: uuidText.nullable() }).parse(req.body);
    res.json({ data: await employeeService.setLogin(callerOf(req), idOf(req.params.id, 'id'), userId) });
  }),
);

hrRouter.get(
  '/employees/:id',
  requireAnyPageAction(['hr-employees'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await employeeService.get(caller, req.params.id!);
    res.json({ data: row });
  }),
);

hrRouter.post(
  '/employees',
  requireAnyPageAction(['hr-employees'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await employeeService.create(caller, req.body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.put(
  '/employees/:id/biometric-code',
  requireAnyPageAction(['hr-employees','hr-attendance'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    await employeeService.updateBiometricCode(caller, req.params.id!, req.body.biometricCode ?? null);
    res.json({ ok: true });
  }),
);

hrRouter.post(
  '/employees/:id/assignments',
  requireAnyPageAction(['hr-employees'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await employeeService.addAssignment(caller, req.params.id!, req.body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.post(
  '/employees/:id/reveal',
  requireAnyPageAction(['hr-employees'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { field, purpose } = req.body;
    const result = await employeeService.revealSensitive(caller, req.params.id!, field, purpose);
    res.json({ data: result });
  }),
);

// ---------------------------------------------------------------------------- Recruitment
hrRouter.get(
  '/requisitions',
  requireAnyPageAction(['hr-recruitment','hr-onboarding'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const rows = await recruitmentService.listRequisitions(caller);
    res.json({ data: rows });
  }),
);

hrRouter.post(
  '/requisitions',
  requireAnyPageAction(['hr-recruitment'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await recruitmentService.createRequisition(caller, req.body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.get(
  '/candidates',
  requireAnyPageAction(['hr-recruitment','hr-onboarding'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await recruitmentService.listCandidates();
    res.json({ data: rows });
  }),
);

hrRouter.post(
  '/candidates',
  requireAnyPageAction(['hr-recruitment'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await recruitmentService.createCandidate(caller, req.body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.get(
  '/offers',
  requireAnyPageAction(['hr-recruitment','hr-onboarding'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await recruitmentService.listOffers();
    res.json({ data: rows });
  }),
);

hrRouter.post(
  '/offers',
  requireAnyPageAction(['hr-recruitment'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await recruitmentService.createOffer(caller, req.body);
    res.status(201).json({ data: row });
  }),
);

// ---------------------------------------------------------------------------- Time & Attendance
hrRouter.get(
  '/shifts',
  requireAnyPageAction(['hr-shifts','hr-attendance'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await attendanceService.listShifts();
    res.json({ data: rows });
  }),
);

hrRouter.get(
  '/rosters',
  requireAnyPageAction(['hr-shifts','hr-attendance'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const { from, to, unitId } = req.query;
    if (!from || !to) throw Errors.validation({ dates: 'from and to dates are required' });
    const rows = await attendanceService.getRosters({
      from: String(from),
      to: String(to),
      unitId: typeof unitId === 'string' ? unitId : undefined,
    });
    res.json({ data: rows });
  }),
);

hrRouter.put(
  '/rosters',
  requireAnyPageAction(['hr-shifts'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await attendanceService.bulkSaveRoster(caller, req.body.items || []);
    res.json({ data: result });
  }),
);

hrRouter.get(
  '/attendance/devices',
  requireAnyPageAction(['hr-attendance','hr-attendance-devices'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const { unitId } = req.query;
    const rows = await attendanceService.listDevices(typeof unitId === 'string' ? unitId : undefined);
    res.json({ data: rows });
  }),
);

hrRouter.post(
  '/attendance/devices',
  requireAnyPageAction(['hr-attendance','hr-attendance-devices'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await attendanceService.createDevice(caller, req.body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.post(
  '/attendance/devices/:id/sync-now',
  requireAnyPageAction(['hr-attendance','hr-attendance-devices'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await attendanceService.syncDevice(req.params.id!, 'MANUAL');
    res.json({ data: result });
  }),
);

hrRouter.get(
  '/attendance/days',
  requirePageAction('hr-attendance', 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { month, employeeId } = req.query;
    const rows = await attendanceService.listDays(
      caller,
      typeof month === 'string' ? month : istDate().slice(0, 7),
      typeof employeeId === 'string' ? employeeId : undefined,
    );
    res.json({ data: rows });
  }),
);

hrRouter.post(
  '/attendance/periods/summarise',
  requireAnyPageAction(['hr-attendance','pay-processing'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { employeeId, fromDate, toDate } = req.body;
    const summary = await attendanceService.summarizePeriod(caller, employeeId, fromDate, toDate);
    res.json({ data: summary });
  }),
);

// ---------------------------------------------------------------------------- Leave
hrRouter.get(
  '/leave/types',
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await leaveService.listTypes();
    res.json({ data: rows });
  }),
);

hrRouter.get(
  '/leave/balances',
  asyncHandler(async (req: Request, res: Response) => {
    const employeeId = idOf(req.query.employeeId, 'employeeId');
    await ownOr(callerOf(req), employeeId, 'hr-leave', 'view');
    res.json({ data: await leaveService.getBalances(employeeId) });
  }),
);

hrRouter.get(
  '/leave/ledger',
  asyncHandler(async (req: Request, res: Response) => {
    const employeeId = idOf(req.query.employeeId, 'employeeId');
    await ownOr(callerOf(req), employeeId, 'hr-leave', 'view');
    const { leaveTypeId } = req.query;
    const rows = await leaveService.getLedger(employeeId, typeof leaveTypeId === 'string' ? leaveTypeId : undefined);
    res.json({ data: rows });
  }),
);

// HR sees every application; anybody else sees only their own.
hrRouter.get(
  '/leave/applications',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const approver = await canOnAny(caller.auth, ['hr-leave'], 'approve');
    const everyone = approver || (await canOnAny(caller.auth, ['hr-leave'], 'view'));
    const mine = await myEmployeeId(caller);
    if (!everyone && !mine) {
      res.json({ data: [], meta: { canApprove: false, myEmployeeId: null } });
      return;
    }
    const rows = await leaveService.listApplications({
      ...(everyone ? {} : { employeeId: mine! }),
      ...(status ? { status } : {}),
    });
    res.json({ data: rows, meta: { canApprove: approver, myEmployeeId: mine } });
  }),
);

hrRouter.post(
  '/leave/apply',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const body = leaveBody.parse(req.body);
    await ownOr(caller, body.employeeId, 'hr-leave', 'add');
    const row = await leaveService.apply(caller, body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.post(
  '/leave/applications/:id/approve',
  requireAnyPageAction(['hr-leave'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = idOf(req.params.id, 'id');
    assertNotOwnRecord(caller.auth, await leaveService.makersOf(id), 'leave application');
    await leaveService.approve(caller, id);
    res.json({ ok: true });
  }),
);

hrRouter.post(
  '/leave/applications/:id/reject',
  requireAnyPageAction(['hr-leave'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = idOf(req.params.id, 'id');
    const { reason } = reasonBody.parse(req.body);
    assertNotOwnRecord(caller.auth, await leaveService.makersOf(id), 'leave application');
    await leaveService.reject(caller, id, reason);
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------------------- Expenses
hrRouter.get(
  '/expenses/categories',
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await expenseService.listCategories();
    res.json({ data: rows });
  }),
);

// HR sees every claim; anybody else sees only their own.
hrRouter.get(
  '/expenses/claims',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { employeeId, status } = req.query;
    const approver = await canOnAny(caller.auth, ['hr-expense'], 'approve');
    const everyone = approver || (await canOnAny(caller.auth, ['hr-expense'], 'view'));
    const mine = await myEmployeeId(caller);
    if (!everyone && !mine) {
      res.json({ data: [], meta: { canApprove: false, myEmployeeId: null } });
      return;
    }
    const wanted = everyone ? (typeof employeeId === 'string' ? employeeId : undefined) : mine!;
    const rows = await expenseService.listClaims(caller, {
      employeeId: wanted,
      status: typeof status === 'string' ? status : undefined,
    });
    res.json({ data: rows, meta: { canApprove: approver, myEmployeeId: mine } });
  }),
);

hrRouter.post(
  '/expenses/claims',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const body = claimBody.parse(req.body);
    await ownOr(caller, body.employeeId, 'hr-expense', 'add');
    const row = await expenseService.createClaim(caller, body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.post(
  '/expenses/claims/:id/submit',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = idOf(req.params.id, 'id');
    const { employeeId } = await expenseService.ownersOf(id);
    await ownOr(caller, employeeId, 'hr-expense', 'submit');
    await expenseService.submitClaim(caller, id);
    res.json({ ok: true });
  }),
);

hrRouter.post(
  '/expenses/claims/:id/approve',
  requireAnyPageAction(['hr-expense'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = idOf(req.params.id, 'id');
    assertNotOwnRecord(caller.auth, (await expenseService.ownersOf(id)).makers, 'expense claim');
    await expenseService.approveClaim(caller, id);
    res.json({ ok: true });
  }),
);

hrRouter.post(
  '/expenses/claims/:id/reject',
  requireAnyPageAction(['hr-expense'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = idOf(req.params.id, 'id');
    const { reason } = reasonBody.parse(req.body);
    assertNotOwnRecord(caller.auth, (await expenseService.ownersOf(id)).makers, 'expense claim');
    await expenseService.rejectClaim(caller, id, reason);
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------------------- Exit & FNF
hrRouter.get(
  '/exits',
  requireAnyPageAction(['hr-exit'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const rows = await exitService.listCases(caller);
    res.json({ data: rows });
  }),
);

hrRouter.get(
  '/exits/:id',
  requireAnyPageAction(['hr-exit'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const row = await exitService.getCase(req.params.id!);
    res.json({ data: row });
  }),
);

hrRouter.post(
  '/exits',
  requireAnyPageAction(['hr-exit'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await exitService.createCase(caller, req.body);
    res.status(201).json({ data: row });
  }),
);

hrRouter.post(
  '/exits/:id/handoff',
  requireAnyPageAction(['hr-exit'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await exitService.createHandoff(caller, req.params.id!);
    res.json({ data: row });
  }),
);

// ---------------------------------------------------------------------------- ESS
hrRouter.get(
  '/ess/me',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const row = await essService.findMyProfile(caller);
    // Phase 37 C4: a login without an employee record is not an error.
    if (!row) {
      res.json({ data: null, message: 'Your login is not linked to an employee record. Ask HR.' });
      return;
    }
    res.json({ data: row });
  }),
);

hrRouter.get(
  '/ess/attendance',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { month } = req.query;
    const rows = await essService.getMyAttendance(caller, typeof month === 'string' ? month : undefined);
    res.json({ data: rows });
  }),
);

hrRouter.get(
  '/ess/leave',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const data = await essService.getMyLeave(caller);
    res.json({ data });
  }),
);

hrRouter.get(
  '/ess/privacy-notice',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const data = await essService.getPrivacyNotice(caller.auth.userId);
    res.json({ data });
  }),
);

hrRouter.post(
  '/ess/privacy-notice/accept',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { noticeId } = req.body;
    await essService.acceptPrivacyNotice(caller, noticeId);
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------------------- Statutory Rules
hrRouter.get(
  '/statutory-rules',
  requireAnyPageAction(['hr-employees','pay-structure','pay-pf'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const rows = await query(prisma, `SELECT * FROM hr_statutory_rules ORDER BY law_basis_code, rule_key`);
    res.json({ data: rows.map(norm) });
  }),
);
