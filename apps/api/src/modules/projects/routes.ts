// apps/api/src/modules/projects/routes.ts
// Projects & Tasks Router: /api/v1/projects
import { Router } from 'express';
import type { Request, Response } from 'express';
import { authenticate, requirePasswordChanged } from '../../core/auth/authenticate';
import { resolveContext } from '../../core/context/resolve-context';
import { asyncHandler } from '../../core/http/async-handler';
import { callerOf } from '../inventory/routes-shared';
import { assertNotOwnRecord, canOnAny, requireAnyPageAction } from '../../core/rbac/guards';
import { accessUserOf, scopeFor } from '../../core/rbac/access';
import { Errors } from '../../core/http/errors';
import { essService } from '../hr/ess-service';
import { z } from 'zod';
import { dataEnvelope } from '../../core/http/envelope';
import { projectService } from './project-service';
import { timesheetService } from './timesheet-service';
import { projectBudgetService } from './project-budget-service';

export const projectsRouter = Router();

// Middleware pipeline
projectsRouter.use(authenticate);
projectsRouter.use(requirePasswordChanged);
projectsRouter.use(resolveContext);
projectsRouter.use(dataEnvelope);

// ---------------------------------------------------------------------------- Timesheets are self-service
const uuidText = z.string().uuid('Invalid id.');
const rejectBody = z.object({ reason: z.string().trim().min(10, 'Write the reason (at least 10 characters).').max(500) });

async function myEmployeeId(caller: ReturnType<typeof callerOf>): Promise<string | null> {
  const row = await essService.findMyProfile(caller);
  return row ? String(row.id) : null;
}

/** The caller's own timesheet is always allowed; anybody else's needs the Timesheets right. */
async function ownOr(caller: ReturnType<typeof callerOf>, employeeId: string, action: 'view' | 'add' | 'edit' | 'submit'): Promise<void> {
  // a narrow (own-records) scope reaches only the caller's own timesheet, whatever the page right says
  const scope = await scopeFor(accessUserOf(caller.auth), 'proj-timesheets');
  if (scope !== 'OWN' && (await canOnAny(caller.auth, ['proj-timesheets'], action))) return;
  if ((await myEmployeeId(caller)) === employeeId) return;
  throw Errors.forbidden('You can only do this for your own timesheet.');
}

// ---------------------------------------------------------------------------- Projects CRUD
projectsRouter.get(
  '/',
  requireAnyPageAction(['proj-projects', 'proj-tasks', 'proj-subtasks', 'proj-milestones', 'proj-team', 'proj-timesheets', 'proj-expenses', 'proj-budget', 'proj-kanban', 'proj-gantt', 'proj-profitability'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { status, customerId, page, size } = req.query;
    const result = await projectService.listProjects(caller, {
      status: typeof status === 'string' ? status : undefined,
      customerId: typeof customerId === 'string' ? customerId : undefined,
      page: page ? Number(page) : undefined,
      size: size ? Number(size) : undefined,
    });
    res.json(result);
  }),
);

projectsRouter.post(
  '/',
  requireAnyPageAction(['proj-projects'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    // The web form used snake_case names; accept both spellings.
    const b = req.body as Record<string, unknown>;
    const result = await projectService.createProject(caller, {
      ...b,
      name: String(b.name ?? ''),
      startDate: String(b.startDate ?? b.start_date ?? ''),
      endDate: String(b.endDate ?? b.end_date ?? ''),
      contractValue: b.contractValue !== undefined || b.contract_value !== undefined ? Number(b.contractValue ?? b.contract_value) : 0,
      billingType: (b.billingType ?? b.billing_type) as string | undefined,
      unitId: (b.unitId as string | undefined) || caller.ctx.unitId || '',
    });
    res.status(201).json(result);
  }),
);

// Timesheet Approval Queue (placed before :id route)
projectsRouter.get(
  '/timesheets/approval-queue',
  requireAnyPageAction(['proj-timesheets'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const rows = await timesheetService.getApprovalQueue(caller);
    res.json(rows);
  }),
);

projectsRouter.get(
  '/timesheets',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { employeeId, status, weekStart } = req.query;
    let wanted = typeof employeeId === 'string' ? employeeId : undefined;
    const narrow = (await scopeFor(accessUserOf(caller.auth), 'proj-timesheets')) === 'OWN';
    if (narrow || !(await canOnAny(caller.auth, ['proj-timesheets'], 'view'))) {
      const mine = await myEmployeeId(caller);
      if (!mine) {
        res.json([]);
        return;
      }
      wanted = mine;
    }
    const rows = await timesheetService.listTimesheets(caller, {
      employeeId: wanted,
      status: typeof status === 'string' ? status : undefined,
      weekStart: typeof weekStart === 'string' ? weekStart : undefined,
    });
    res.json(rows);
  }),
);

projectsRouter.post(
  '/timesheets',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    await ownOr(caller, uuidText.parse(req.body?.employeeId), 'add');
    const result = await timesheetService.createTimesheet(caller, req.body);
    res.status(201).json(result);
  }),
);

projectsRouter.get(
  '/timesheets/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = uuidText.parse(req.params.id);
    await ownOr(caller, (await timesheetService.makersOf(id)).employeeId, 'view');
    const result = await timesheetService.getTimesheet(caller, id);
    res.json(result);
  }),
);

projectsRouter.put(
  '/timesheets/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = uuidText.parse(req.params.id);
    await ownOr(caller, (await timesheetService.makersOf(id)).employeeId, 'edit');
    const result = await timesheetService.updateTimesheet(caller, id, req.body);
    res.json(result);
  }),
);

projectsRouter.delete(
  '/timesheets/:id',
  requireAnyPageAction(['proj-timesheets'], 'delete'),
  asyncHandler(async (req: Request, res: Response) => {
    const id = uuidText.parse(req.params.id);
    await timesheetService.makersOf(id);
    await timesheetService.deleteTimesheet(id);
    res.json({ id });
  }),
);

projectsRouter.post(
  '/timesheets/:id/submit',
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = uuidText.parse(req.params.id);
    await ownOr(caller, (await timesheetService.makersOf(id)).employeeId, 'submit');
    const result = await timesheetService.submitTimesheet(caller, id);
    res.json(result);
  }),
);

projectsRouter.post(
  '/timesheets/:id/approve',
  requireAnyPageAction(['proj-timesheets'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = uuidText.parse(req.params.id);
    assertNotOwnRecord(caller.auth, (await timesheetService.makersOf(id)).makers, 'timesheet');
    const result = await timesheetService.approveTimesheet(caller, id);
    res.json(result);
  }),
);

projectsRouter.post(
  '/timesheets/:id/reject',
  requireAnyPageAction(['proj-timesheets'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const id = uuidText.parse(req.params.id);
    const { reason } = rejectBody.parse(req.body ?? {});
    assertNotOwnRecord(caller.auth, (await timesheetService.makersOf(id)).makers, 'timesheet');
    const result = await timesheetService.rejectTimesheet(caller, id, reason);
    res.json(result);
  }),
);

projectsRouter.get(
  '/:id',
  requireAnyPageAction(['proj-projects', 'proj-tasks', 'proj-subtasks', 'proj-milestones', 'proj-team', 'proj-timesheets', 'proj-expenses', 'proj-budget', 'proj-kanban', 'proj-gantt', 'proj-profitability'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.getProject(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.patch(
  '/:id',
  requireAnyPageAction(['proj-projects'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.updateProject(caller, req.params.id!, req.body);
    res.json(result);
  }),
);

projectsRouter.post(
  '/:id/activate',
  requireAnyPageAction(['proj-projects'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.activateProject(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.post(
  '/:id/hold',
  requireAnyPageAction(['proj-projects'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.holdProject(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.post(
  '/:id/complete',
  requireAnyPageAction(['proj-projects'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.completeProject(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.post(
  '/:id/close',
  requireAnyPageAction(['proj-projects'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.closeProject(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.post(
  '/:id/set-baseline',
  requireAnyPageAction(['proj-projects', 'proj-gantt'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.setBaseline(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.get(
  '/:id/gantt',
  requireAnyPageAction(['proj-gantt', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.getGantt(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.get(
  '/:id/critical-path',
  requireAnyPageAction(['proj-gantt', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const gantt = await projectService.getGantt(caller, req.params.id!);
    res.json({
      criticalPathTaskIds: gantt.criticalPathTaskIds,
      projectDurationDays: gantt.projectDurationDays,
    });
  }),
);

projectsRouter.get(
  '/:id/evm',
  requireAnyPageAction(['proj-profitability', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.getEvm(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.get(
  '/:id/profitability',
  requireAnyPageAction(['proj-profitability', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.getProfitability(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.get(
  '/:id/budget-vs-actual',
  requireAnyPageAction(['proj-budget', 'proj-profitability', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectBudgetService.getBudgetVsActual(caller, req.params.id!);
    res.json(result);
  }),
);

// ---------------------------------------------------------------------------- Tasks
projectsRouter.get(
  '/:id/tasks',
  requireAnyPageAction(['proj-tasks', 'proj-kanban', 'proj-gantt', 'proj-projects', 'proj-timesheets'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const rows = await projectService.listTasks(caller, req.params.id!);
    res.json(rows);
  }),
);

projectsRouter.post(
  '/:id/tasks',
  requireAnyPageAction(['proj-tasks', 'proj-kanban'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    // say which box is wrong: without this a missing name or date reaches the database and fails there
    const b = (req.body ?? {}) as Record<string, unknown>;
    const bad: Record<string, string> = {};
    if (!String(b.name ?? '').trim()) bad.name = 'Task name is required.';
    if (!b.plannedStart) bad.plannedStart = 'Start date is required.';
    if (!b.plannedEnd) bad.plannedEnd = 'Due date is required.';
    else if (String(b.plannedEnd) < String(b.plannedStart ?? '')) bad.plannedEnd = 'The due date is before the start date.';
    if (Object.keys(bad).length) throw Errors.validation(bad);
    const result = await projectService.createTask(caller, {
      ...req.body,
      projectId: req.params.id!,
    });
    res.status(201).json(result);
  }),
);

projectsRouter.patch(
  '/tasks/:id/progress',
  requireAnyPageAction(['proj-tasks', 'proj-kanban'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const { progressPct } = req.body;
    const result = await projectService.updateTaskProgress(caller, req.params.id!, Number(progressPct ?? 0));
    res.json(result);
  }),
);

projectsRouter.post(
  '/tasks/:id/dependencies',
  requireAnyPageAction(['proj-tasks', 'proj-gantt'], 'edit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectService.addDependency(caller, {
      predecessorId: req.params.id!,
      successorId: req.body.successorId,
      type: req.body.type,
      lagDays: req.body.lagDays,
    });
    res.status(201).json(result);
  }),
);

// ---------------------------------------------------------------------------- Budgets & Expenses
projectsRouter.get(
  '/:id/budgets',
  requireAnyPageAction(['proj-budget', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const rows = await projectBudgetService.listBudgets(caller, req.params.id!);
    res.json(rows);
  }),
);

projectsRouter.post(
  '/:id/budgets',
  requireAnyPageAction(['proj-budget'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectBudgetService.createBudget(caller, {
      projectId: req.params.id!,
      lines: req.body.lines ?? [],
    });
    res.status(201).json(result);
  }),
);

projectsRouter.post(
  '/budgets/:id/approve',
  requireAnyPageAction(['proj-budget'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectBudgetService.approveBudget(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.get(
  '/:id/expenses',
  requireAnyPageAction(['proj-expenses', 'proj-projects'], 'view'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const rows = await projectBudgetService.listExpenses(caller, req.params.id!);
    res.json(rows);
  }),
);

projectsRouter.post(
  '/:id/expenses',
  requireAnyPageAction(['proj-expenses'], 'add'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectBudgetService.createExpense(caller, {
      projectId: req.params.id!,
      ...req.body,
    });
    res.status(201).json(result);
  }),
);

projectsRouter.post(
  '/expenses/:id/submit',
  requireAnyPageAction(['proj-expenses'], 'submit'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    // an own-records scope may send only the expense it entered
    if ((await scopeFor(accessUserOf(caller.auth), 'proj-expenses')) === 'OWN') {
      const own = await projectBudgetService.createdBy(req.params.id!);
      if (own !== caller.auth.userId) throw Errors.forbidden('You can only send your own expense for approval.');
    }
    const result = await projectBudgetService.submitExpense(caller, req.params.id!);
    res.json(result);
  }),
);

projectsRouter.post(
  '/expenses/:id/approve',
  requireAnyPageAction(['proj-expenses'], 'approve'),
  asyncHandler(async (req: Request, res: Response) => {
    const caller = callerOf(req);
    const result = await projectBudgetService.approveExpense(caller, req.params.id!);
    res.json(result);
  }),
);
