-- Quality menu: "Supplier Rating" takes the place of "Conformance NCR" (owner, 2026-12-07). The rating itself is the
-- existing monthly supplier evaluation; this only registers the menu page. Conformance NCR records are kept.
INSERT INTO "module_controls" ("page_id","owner_department","approval_required","updated_at")
SELECT 'qms-supplier-rating', d.name, false, now()
  FROM "departments" d WHERE d.name = 'Quality'
ON CONFLICT ("page_id") DO NOTHING;
