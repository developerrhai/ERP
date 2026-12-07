-- Quality menu: "Continuous Improvement" gets its own page below "Template & Feature" (owner, 2026-12-08). The projects
-- are the existing CI forms, until now a tab of CAPA; this registers the page and moves their attachments with them.
INSERT INTO "module_controls" ("page_id","owner_department","approval_required","updated_at")
SELECT 'qms-ci', d.name, false, now()
  FROM "departments" d WHERE d.name = 'Quality'
ON CONFLICT ("page_id") DO NOTHING;

UPDATE "record_documents" r SET "page_id" = 'qms-ci'
  FROM "qms_forms" f
 WHERE r."page_id" = 'qms-capa' AND f."id"::text = r."record_id"::text AND f."kind" = 'CI';
