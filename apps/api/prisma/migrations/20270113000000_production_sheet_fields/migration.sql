-- The columns of the client's production workbook (Inward, outward, Rework) that the job-work registers did not keep.
-- All optional: existing rows stay valid.
ALTER TABLE "mfg_jw_lines"
  ADD COLUMN IF NOT EXISTS "po_type" varchar(40),
  ADD COLUMN IF NOT EXISTS "description" varchar(300),
  ADD COLUMN IF NOT EXISTS "po_open_qty" numeric(18,3),
  ADD COLUMN IF NOT EXISTS "net_price" numeric(18,2),
  ADD COLUMN IF NOT EXISTS "po_date" date,
  ADD COLUMN IF NOT EXISTS "delivery_date" date,
  ADD COLUMN IF NOT EXISTS "confirmation_date" date;

ALTER TABLE "mfg_jw_rework"
  ADD COLUMN IF NOT EXISTS "description" varchar(300);
