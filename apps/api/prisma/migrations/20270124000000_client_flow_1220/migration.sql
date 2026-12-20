-- Client flow report 1220: Quotation, Sales Invoice and Purchase Invoice are finalised by Save (no approval loop).
-- Turning "approval required" back on for a module in the Control Center restores Draft -> Submit -> Approve.
INSERT INTO "module_controls" ("page_id","owner_department","approval_required","updated_at")
VALUES ('sales-quotations','Sales',false,now()),
       ('sales-invoices','Finance',false,now()),
       ('scm-purchaseinvoice','Purchase',false,now())
ON CONFLICT ("page_id") DO UPDATE SET "approval_required" = false, "updated_at" = now();
