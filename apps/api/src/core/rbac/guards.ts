// Permission helpers for the modules that were mounted with a login check only (HR, Payroll, Projects, Service,
// Logistics, BI) and the maker ≠ checker rule for their approve buttons.
import type { RequestHandler } from 'express';
import type { AuthContext } from '../auth/auth-context';
import { asyncHandler } from '../http/async-handler';
import { AppError, Errors } from '../http/errors';
import { pageInfo } from '../registry';
import { accessUserOf, can, runModuleGate } from './access';
import type { Action } from './permission-model';
import { SUPER_USER_LEVEL } from './role-rules';

/** True when the caller may do `action` on at least one of the pages. */
export async function canOnAny(auth: AuthContext, pages: readonly string[], action: Action): Promise<boolean> {
  const user = accessUserOf(auth);
  for (const pageId of pages) {
    if (await can(user, pageId, action)) return true;
  }
  return false;
}

/**
 * Route guard: the caller needs `action` on at least one of the pages. A read endpoint is usually shared by several
 * screens (the project list feeds the Kanban, Gantt and timesheet pages), so any one of them is enough.
 */
export function requireAnyPageAction(pages: readonly string[], action: Action): RequestHandler {
  for (const pageId of pages) {
    if (!pageInfo(pageId)) throw new Error(`requireAnyPageAction: unknown page id ${pageId}`);
  }
  return asyncHandler(async (req, _res, next) => {
    if (!req.auth) throw Errors.unauthenticated();
    const user = accessUserOf(req.auth);
    for (const pageId of pages) {
      if (await can(user, pageId, action)) {
        await runModuleGate(pageId, req);
        next();
        return;
      }
    }
    throw Errors.forbidden();
  });
}

/**
 * Maker ≠ checker: whoever created, submitted or benefits from a record cannot approve it. The Super User (the
 * owner) is the one exception, so a one-person company is never locked out of its own books.
 */
export function assertNotOwnRecord(auth: AuthContext, makers: readonly unknown[], what: string): void {
  if (auth.level >= SUPER_USER_LEVEL) return;
  if (makers.some((m) => typeof m === 'string' && m === auth.userId)) {
    throw new AppError(403, 'SELF_APPROVAL', `You cannot approve your own ${what}. Ask another approver.`);
  }
}
