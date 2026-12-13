-- QMS change round (docs2 v3.1, 12 December). Adds only new nullable columns; no existing data is changed.

-- Customer Complaint Record / NCR: drawing number (or "not applicable"), PO and invoice / challan numbers.
ALTER TABLE "qms_ncrs" ADD COLUMN IF NOT EXISTS "drawing_no" varchar(60);
ALTER TABLE "qms_ncrs" ADD COLUMN IF NOT EXISTS "drawing_na" boolean NOT NULL DEFAULT false;
ALTER TABLE "qms_ncrs" ADD COLUMN IF NOT EXISTS "po_no" varchar(60);
ALTER TABLE "qms_ncrs" ADD COLUMN IF NOT EXISTS "invoice_no" varchar(60);

-- CAPA raised from inside an NCR or a rejection: the record it came from, one live CAPA per record.
ALTER TABLE "qms_forms" ADD COLUMN IF NOT EXISTS "source_type" varchar(10);
ALTER TABLE "qms_forms" ADD COLUMN IF NOT EXISTS "source_id" uuid;
CREATE UNIQUE INDEX IF NOT EXISTS "qms_forms_source_uq" ON "qms_forms"("source_type", "source_id")
  WHERE "source_id" IS NOT NULL AND "deleted_at" IS NULL AND "status" <> 'Cancelled';

-- Raw material grade, shown on the purchase screens in place of the material code.
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "material_grade" varchar(60);
