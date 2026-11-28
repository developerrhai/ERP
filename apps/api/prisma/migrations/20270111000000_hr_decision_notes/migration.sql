-- Who decided a leave application or an expense claim, when, and why it was refused.
ALTER TABLE leave_applications
  ADD COLUMN IF NOT EXISTS decided_by_id uuid,
  ADD COLUMN IF NOT EXISTS decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_note text;

ALTER TABLE hr_expense_claims
  ADD COLUMN IF NOT EXISTS decided_by_id uuid,
  ADD COLUMN IF NOT EXISTS decided_at timestamptz,
  ADD COLUMN IF NOT EXISTS decision_note text;
