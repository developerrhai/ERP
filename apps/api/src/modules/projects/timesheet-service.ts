// apps/api/src/modules/projects/timesheet-service.ts
import { prisma } from '../../core/db/prisma';
import { Errors } from '../../core/http/errors';
import { norm, query, exec, insertRow } from '../procurement/core';
import type { Row } from '../procurement/core';
import type { Caller } from '../records/service';
import { costCenterOrDefault } from '../finance/cost-center';
import { PostingService } from '../finance/posting-service';
import { NumberingService } from '../../core/numbering';

export class TimesheetService {
  async listTimesheets(
    caller: Caller,
    params: { employeeId?: string; status?: string; weekStart?: string },
  ): Promise<Row[]> {
    const conds: string[] = ['1=1'];
    const args: unknown[] = [];

    if (params.employeeId) {
      args.push(params.employeeId);
      conds.push(`t.employee_id = $${args.length}::uuid`);
    }
    if (params.status) {
      args.push(params.status);
      conds.push(`t.status = $${args.length}`);
    }
    if (params.weekStart) {
      args.push(params.weekStart);
      conds.push(`t.week_start = $${args.length}::date`);
    }

    const sql = `
      SELECT t.*, t.week_start AS week_start_date, e.emp_code, e.first_name || ' ' || e.last_name AS employee_name,
             (SELECT COALESCE(SUM(l.billable_hours), 0)::float8 FROM timesheet_lines l WHERE l.timesheet_id = t.id) AS total_billable_hours
      FROM timesheets t
      JOIN employees e ON e.id = t.employee_id
      WHERE ${conds.join(' AND ')}
      ORDER BY t.week_start DESC, t.created_at DESC
    `;
    const rows = await query(prisma, sql, ...args);
    return rows.map(norm);
  }

  async getTimesheet(caller: Caller, id: string): Promise<Row> {
    const rows = await query(
      prisma,
      `SELECT t.*, t.week_start AS week_start_date, e.emp_code, e.first_name || ' ' || e.last_name AS employee_name,
             (SELECT COALESCE(SUM(l.billable_hours), 0)::float8 FROM timesheet_lines l WHERE l.timesheet_id = t.id) AS total_billable_hours
       FROM timesheets t
       JOIN employees e ON e.id = t.employee_id
       WHERE t.id = $1::uuid`,
      id,
    );
    if (!rows[0]) throw Errors.notFound(`Timesheet not found: ${id}`);
    const ts = norm(rows[0]);

    const lines = await query(
      prisma,
      `SELECT l.*, p.name AS project_name, p.code AS project_no, k.name AS task_name
       FROM timesheet_lines l
       JOIN projects p ON p.id = l.project_id
       LEFT JOIN project_tasks k ON k.id = l.task_id
       WHERE l.timesheet_id = $1::uuid
       ORDER BY l.work_date ASC, l.created_at ASC`,
      id,
    );
    ts.lines = lines.map(norm);
    return ts;
  }

  /** Day totals (max 24 h), open project and team membership: the same checks when a timesheet is made or changed. */
  private async checkLines(
    employeeId: string,
    lines: Array<{ workDate: string; projectId: string; hours: number }>,
  ): Promise<void> {
    if (!lines.length) throw Errors.validation({ lines: 'Add at least one line.' });
    // 1. Validate hours per day across lines <= 24 (TS_DAY_HRS)
    const hoursByDate = new Map<string, number>();
    for (const l of lines) {
      const prev = hoursByDate.get(l.workDate) ?? 0;
      const total = prev + l.hours;
      if (total > 24) {
        throw Errors.validation({
          hours: `TS_DAY_HRS: Hours on ${l.workDate} exceed 24.`,
        });
      }
      hoursByDate.set(l.workDate, total);
    }

    // 2. Validate project team membership (TS_NOT_MEMBER)
    for (const l of lines) {
      const pRows = await query(
        prisma,
        `SELECT code AS project_no, status FROM projects WHERE id = $1::uuid`,
        l.projectId,
      );
      if (!pRows[0]) throw Errors.notFound(`Project not found: ${l.projectId}`);
      if (pRows[0].status === 'CLOSED') {
        throw Errors.conflict(`PRJ_CLOSED: Project ${pRows[0].project_no} is closed; reopen it to book cost.`);
      }

      const teamRows = await query(
        prisma,
        `SELECT id FROM project_team WHERE project_id = $1::uuid AND employee_id = $2::uuid`,
        l.projectId,
        employeeId,
      );
      if (teamRows.length === 0) {
        throw Errors.forbidden(`TS_NOT_MEMBER: You are not on project ${pRows[0].project_no} for that date.`);
      }
    }
  }

  async createTimesheet(
    caller: Caller,
    input: {
      employeeId: string;
      weekStartDate: string;
      lines: Array<{
        workDate: string;
        projectId: string;
        taskId?: string;
        hours: number;
        billableHours?: number;
        description?: string;
      }>;
    },
  ): Promise<Row> {
    // 0. One timesheet per employee per week (unique employee_id + week_start): a clear 409, not a database error
    const existing = await query(
      prisma,
      `SELECT timesheet_no, status FROM timesheets WHERE employee_id = $1::uuid AND week_start = $2::date`,
      input.employeeId,
      input.weekStartDate,
    );
    if (existing[0]) {
      throw Errors.conflict(
        `A timesheet for the week starting ${input.weekStartDate} already exists (${String(existing[0].timesheet_no)}, ${String(existing[0].status)}). Open it instead of creating a new one.`,
      );
    }

    await this.checkLines(input.employeeId, input.lines);

    let totalHours = 0;
    let totalBillable = 0;
    for (const l of input.lines) {
      totalHours += l.hours;
      totalBillable += l.billableHours ?? l.hours;
    }

    let timesheetId: string;
    try {
      timesheetId = await insertRow(prisma, 'timesheets', {
        timesheet_no: `TS-${input.weekStartDate.replace(/-/g, '')}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
        employee_id: input.employeeId,
        week_start: input.weekStartDate,
        total_hours: totalHours,
        status: 'DRAFT',
        created_by_id: caller.auth.userId,
      });
    } catch (e) {
      // two requests at the same moment can both pass the check above; the unique key still stops the second one
      if (/ts_emp_week_unique|employee_id, week_start/.test(String((e as Error).message))) {
        throw Errors.conflict(`A timesheet for the week starting ${input.weekStartDate} already exists. Open it instead of creating a new one.`);
      }
      throw e;
    }

    for (const l of input.lines) {
      await insertRow(prisma, 'timesheet_lines', {
        timesheet_id: timesheetId,
        work_date: l.workDate,
        project_id: l.projectId,
        task_id: l.taskId ?? null,
        hours: l.hours,
        billable_hours: l.billableHours ?? l.hours,
        description: l.description ?? null,
      });
    }

    return this.getTimesheet(caller, timesheetId);
  }

  /** The employee corrects a Draft or Rejected timesheet: the lines are replaced and the totals recalculated. */
  async updateTimesheet(
    caller: Caller,
    id: string,
    input: {
      lines: Array<{ workDate: string; projectId: string; taskId?: string; hours: number; billableHours?: number; description?: string }>;
    },
  ): Promise<Row> {
    const ts = await this.getTimesheet(caller, id);
    if (!['DRAFT', 'REJECTED'].includes(String(ts.status))) {
      throw Errors.conflict(`Only a draft or rejected timesheet can be changed. This one is ${String(ts.status)}.`);
    }
    await this.checkLines(String(ts.employeeId), input.lines);
    const totalHours = input.lines.reduce((n, l) => n + l.hours, 0);
    await prisma.$transaction(async (tx) => {
      const locked = (await query(tx, `SELECT status FROM timesheets WHERE id = $1::uuid FOR UPDATE`, id))[0];
      if (!locked || !['DRAFT', 'REJECTED'].includes(String(locked.status))) throw Errors.conflict('This timesheet was changed by someone else. Reload it.');
      await exec(tx, `DELETE FROM timesheet_lines WHERE timesheet_id = $1::uuid`, id);
      for (const l of input.lines) {
        await insertRow(tx, 'timesheet_lines', {
          timesheet_id: id,
          work_date: l.workDate,
          project_id: l.projectId,
          task_id: l.taskId ?? null,
          hours: l.hours,
          billable_hours: l.billableHours ?? l.hours,
          description: l.description ?? null,
        });
      }
      await exec(tx, `UPDATE timesheets SET total_hours = $2, updated_at = now() WHERE id = $1::uuid`, id, totalHours);
    });
    return this.getTimesheet(caller, id);
  }

  /** Only a Draft that was never sent can be deleted. */
  async deleteTimesheet(id: string): Promise<void> {
    const gone = await query(prisma, `DELETE FROM timesheets WHERE id = $1::uuid AND status = 'DRAFT' RETURNING id`, id);
    if (!gone[0]) throw Errors.conflict('Only a draft timesheet can be deleted.');
  }

  /** The employee's login and whoever typed the timesheet in: neither may approve it. */
  async makersOf(id: string): Promise<{ employeeId: string; makers: (string | null)[] }> {
    const row = (
      await query(
        prisma,
        `SELECT t.employee_id::text AS employee_id, t.created_by_id::text AS created_by, e.user_id::text AS employee_user
           FROM timesheets t JOIN employees e ON e.id = t.employee_id WHERE t.id = $1::uuid`,
        id,
      )
    )[0];
    if (!row) throw Errors.notFound(`Timesheet not found: ${id}`);
    return { employeeId: String(row.employee_id), makers: [row.created_by as string | null, row.employee_user as string | null] };
  }

  async submitTimesheet(caller: Caller, id: string): Promise<Row> {
    const changed = await query(
      prisma,
      `UPDATE timesheets SET status = 'SUBMITTED', rejection_reason = NULL, updated_at = now()
        WHERE id = $1::uuid AND status IN ('DRAFT','REJECTED') RETURNING id`,
      id,
    );
    if (!changed[0]) {
      const ts = await this.getTimesheet(caller, id);
      throw Errors.conflict(`Only a draft or rejected timesheet can be submitted. This one is ${String(ts.status)}.`);
    }
    return this.getTimesheet(caller, id);
  }

  async approveTimesheet(caller: Caller, id: string): Promise<Row> {
    const ts = await this.getTimesheet(caller, id);
    if (ts.status === 'APPROVED') return ts;
    if (ts.status !== 'SUBMITTED') {
      throw Errors.conflict(`Only a submitted timesheet can be approved. This one is ${String(ts.status)}.`);
    }

    // The employee's plant comes from the current assignment (employees has no unit_id column).
    const empRows = await query(
      prisma,
      `SELECT e.id, e.emp_code,
              (SELECT a.unit_id FROM employee_assignments a
                WHERE a.employee_id = e.id AND a.effective_from <= $2::date
                  AND (a.effective_to IS NULL OR a.effective_to >= $2::date)
                ORDER BY a.effective_from DESC LIMIT 1) AS unit_id,
              (SELECT s.monthly_ctc FROM employee_salary_assignments s
                WHERE s.employee_id = e.id AND s.status = 'ACTIVE' AND s.effective_from <= $2::date
                  AND (s.effective_to IS NULL OR s.effective_to >= $2::date)
                ORDER BY s.effective_from DESC LIMIT 1) AS monthly_ctc
         FROM employees e WHERE e.id = $1::uuid`,
      ts.employeeId,
      ts.weekStart,
    );
    const emp = empRows[0];
    // Cost rate per hour (TS_NO_RATE): the rate agreed for the employee on that project, else monthly pay / (26 days x 8 hours).
    const ctcRate = Number(emp?.monthly_ctc ?? 0) > 0 ? Math.round((Number(emp?.monthly_ctc) / 208) * 100) / 100 : 0;
    const teamRates = await query(
      prisma,
      `SELECT project_id, cost_rate FROM project_team WHERE employee_id = $1::uuid`,
      ts.employeeId,
    );
    const teamRateOf = new Map(teamRates.map((r) => [String(r.project_id), Number(r.cost_rate ?? 0)]));
    const rateFor = (projectId: string) => {
      const t = teamRateOf.get(projectId) ?? 0;
      return t > 0 ? t : ctcRate;
    };
    const lines = (ts.lines as Row[]) || [];
    for (const l of lines) {
      if (rateFor(String(l.projectId)) <= 0) {
        throw Errors.conflict(`TS_NO_RATE: No cost rate for employee ${emp?.emp_code ?? ts.employeeId}; ask HR.`);
      }
    }

    // Freeze rate on lines and compute total cost per project
    const projectTotals = new Map<string, number>();
    for (const l of lines) {
      const costRate = rateFor(String(l.projectId));
      const lineCost = Math.round(Number(l.hours) * costRate * 100) / 100;
      await exec(
        prisma,
        `UPDATE timesheet_lines
         SET cost_rate = $1, cost_amount = $2
         WHERE id = $3::uuid`,
        costRate,
        lineCost,
        l.id,
      );
      const projId = String(l.projectId);
      const prev = projectTotals.get(projId) ?? 0;
      projectTotals.set(projId, prev + lineCost);
    }

    // Post to GL through PostingService
    // Dr Project Labour Cost 5112 (with project_id) / Cr Labour Cost Absorbed 5113
    const unitId = (emp?.unit_id as string) || caller.ctx.unitId || '';
    const docDate = String(ts.weekStart);

    const glLines: any[] = [];
    let grandTotalCost = 0;

    for (const [projId, pCost] of projectTotals.entries()) {
      grandTotalCost += pCost;
      const project = (await query(prisma, `SELECT cost_center_id::text AS cc FROM projects WHERE id = $1::uuid`, projId))[0];
      glLines.push({
        accountCode: '5104', // Direct Labour (booked to the project)
        costCenterId: await costCenterOrDefault(prisma, unitId, project?.cc),
        debit: pCost.toFixed(2),
        credit: '0.00',
        projectId: projId,
        narration: `Timesheet labour cost: ${String(ts.employeeName)} (${docDate})`,
      });
    }

    glLines.push({
      accountCode: '6101', // moved out of Salaries and Wages into direct labour
      costCenterId: await costCenterOrDefault(prisma, unitId),
      debit: '0.00',
      credit: grandTotalCost.toFixed(2),
      narration: `Absorbed labour cost: ${String(ts.employeeName)} (${docDate})`,
    });

    // one transaction (the debit = credit check runs when it ends): no approval without its journal
    await prisma.$transaction(async (tx) => {
      const locked = (await query(tx, `SELECT status FROM timesheets WHERE id = $1::uuid FOR UPDATE`, id))[0];
      if (locked?.status !== 'SUBMITTED') throw Errors.conflict('This timesheet was already decided.');
      const posted = await PostingService.postJournal(
        tx,
        {
          unitId,
          docDate,
          voucherType: 'Journal',
          source: 'EVENT',
          sourceDocType: 'TIMESHEET',
          sourceDocId: String(ts.id),
          sourceDocNo: `TS-${String(ts.employeeId).slice(0, 8)}-${docDate}`,
          narration: `Labour booking for week ${docDate} - ${String(ts.employeeName)}`,
          lines: glLines,
        },
        { userId: caller.auth.userId },
      );
      await exec(
        tx,
        `UPDATE timesheets
            SET status = 'APPROVED', approver_id = $1::uuid, approved_at = now(), journal_id = $2::uuid, updated_at = now()
          WHERE id = $3::uuid`,
        caller.auth.userId,
        posted.id,
        id,
      );
    });

    return this.getTimesheet(caller, id);
  }

  async rejectTimesheet(caller: Caller, id: string, reason: string): Promise<Row> {
    const changed = await query(
      prisma,
      `UPDATE timesheets SET status = 'REJECTED', rejection_reason = $2, approver_id = $3::uuid, updated_at = now()
        WHERE id = $1::uuid AND status = 'SUBMITTED' RETURNING id`,
      id,
      reason,
      caller.auth.userId,
    );
    if (!changed[0]) {
      const ts = await this.getTimesheet(caller, id);
      throw Errors.conflict(`Only a submitted timesheet can be rejected. This one is ${String(ts.status)}.`);
    }
    return this.getTimesheet(caller, id);
  }

  async getApprovalQueue(caller: Caller): Promise<Row[]> {
    const rows = await query(
      prisma,
      `SELECT t.*, t.week_start AS week_start_date, e.emp_code, e.first_name || ' ' || e.last_name AS employee_name,
             (SELECT COALESCE(SUM(l.billable_hours), 0)::float8 FROM timesheet_lines l WHERE l.timesheet_id = t.id) AS total_billable_hours
       FROM timesheets t
       JOIN employees e ON e.id = t.employee_id
       WHERE t.status = 'SUBMITTED'
       ORDER BY t.week_start ASC`,
    );
    return rows.map(norm);
  }
}

export const timesheetService = new TimesheetService();
