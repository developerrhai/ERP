// The cost centre used when an operational document (service visit, timesheet, fuel log ...) posts to an account
// that requires one and the record itself names none.
import type { Db } from '../../core/db/prisma';
import { Errors } from '../../core/http/errors';
import { query } from '../procurement/core';

export async function costCenterOrDefault(db: Db, unitId: string, preferred?: unknown): Promise<string> {
  if (typeof preferred === 'string' && preferred) return preferred;
  const row = (
    await query(
      db,
      `SELECT id::text AS id FROM cost_centers
        WHERE deleted_at IS NULL AND status = 'Active' AND NOT is_group AND (unit_id IS NULL OR unit_id = $1::uuid)
        ORDER BY CASE WHEN unit_id = $1::uuid THEN 0 ELSE 1 END, code LIMIT 1`,
      unitId,
    )
  )[0];
  if (!row) {
    throw Errors.validation({ costCenter: 'No cost centre is set up for this plant. Ask Finance to add one, then try again.' });
  }
  return String(row.id);
}
