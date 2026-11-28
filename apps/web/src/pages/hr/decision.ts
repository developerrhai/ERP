// Shared by the Leave and Expense screens: status wording and the "not your own record" rule the server also enforces.
import type { HrDecisionStatus } from '../../lib/hrApi';

export const STATUS_TONE: Record<HrDecisionStatus, string> = {
  DRAFT: 'draft',
  PENDING_APPROVAL: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
  PAID: 'approved',
};

export const statusText = (s: string): string => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

/** Maker ≠ checker. The Super Admin (owner) is the one exception, as on the server. */
export function isOwnRecord(row: { employeeUserId: string | null; createdById: string | null }, userId: string, role: string): boolean {
  if (role === 'SUPER_ADMIN' || role === 'SUPER_USER') return false;
  return row.employeeUserId === userId || row.createdById === userId;
}
