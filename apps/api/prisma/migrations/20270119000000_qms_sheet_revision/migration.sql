-- QMS change round of 12-Dec (docs2/Sawant_Group_QMS_Consolidated_Requirements_and_Notes12134.pdf): inspection sheets
-- and certificates. Additive only: nothing is dropped, saved sheets keep their limits, checkpoints and judgement.

-- ------------------------------------------------------------------ readings grid
-- Specification with a minus and a plus tolerance (kept as typed; lsl / usl are derived from them), and CTQ / Other.
-- check_type (STANDARD / CONDITIONED) stays: it is the judgement rule of the sheet.
ALTER TABLE "qms_inspection_rows"
  ADD COLUMN "tol_minus" varchar(20),
  ADD COLUMN "tol_plus" varchar(20),
  ADD COLUMN "checkpoint" varchar(8);
ALTER TABLE "qms_inspection_rows" ADD CONSTRAINT "qms_rows_checkpoint_chk" CHECK ("checkpoint" IS NULL OR "checkpoint" IN ('CTQ','OTHER'));

-- ------------------------------------------------------------------ "Accepted Under Deviation" result, "Hold" decision
ALTER TABLE "qms_inspections" DROP CONSTRAINT "qms_insp_result_chk";
ALTER TABLE "qms_inspections" ADD CONSTRAINT "qms_insp_result_chk" CHECK ("result" IS NULL OR "result" IN ('ACCEPTED','REJECTED','CONDITIONAL','DEVIATION'));
ALTER TABLE "qms_inspections" DROP CONSTRAINT "qms_insp_decision_chk";
ALTER TABLE "qms_inspections" ADD CONSTRAINT "qms_insp_decision_chk" CHECK ("decision" IS NULL OR "decision" IN ('ACCEPTED','REJECTED','PARTIAL','CONDITIONAL','HOLD'));

-- ------------------------------------------------------------------ certificates
ALTER TABLE quality_certificates
  ADD COLUMN IF NOT EXISTS po_no text,
  ADD COLUMN IF NOT EXISTS received_qty numeric(18,3),
  ADD COLUMN IF NOT EXISTS prepared_by text,
  ADD COLUMN IF NOT EXISTS approved_by text;

-- ------------------------------------------------------------------ the alert of a lot put on hold (in-app and e-mail)
INSERT INTO "notification_types"
  ("code", "module", "category", "label", "label_hi", "priority", "enabled",
   "allowed_channels", "default_channels", "mandatory_channels", "sensitive",
   "title_tpl", "body_tpl", "deep_link_tpl", "collapse_key_tpl", "digest_allowed")
VALUES
  ('quality.hold', 'Quality', 'ALERT', 'Incoming lot put on hold', 'आवक लॉट होल्ड पर रखा गया', 'HIGH', true,
   ARRAY['IN_APP','EMAIL','PUSH'], ARRAY['IN_APP','EMAIL'], ARRAY['IN_APP'], false, '{{title}}', '{{body}}', '/m/qms-incoming', 'quality:{{entityId}}', false)
ON CONFLICT ("code") DO NOTHING;

-- ------------------------------------------------------------------ new versions of the four inspection forms
-- Every ACTIVE form of these types (general, customer-wise and unit-wise) gets one new version. A field that is listed
-- here keeps its own type / required flag and takes the listed label; "add" says whether a form without it gets it.
-- Fields of the client's own that are not listed stay at the end. Sheets already made keep the version they were made with.
CREATE TABLE "_qms_rev_fields" ("kind" text, "pos" int, "key" text, "add" boolean, "def" jsonb);
INSERT INTO "_qms_rev_fields" ("kind", "pos", "key", "add", "def") VALUES
  ('INCOMING', 1, 'supplier', false, '{"key":"supplier","label":"Supplier","type":"supplier","required":true}'),
  ('INCOMING', 2, 'po_no', true, '{"key":"po_no","label":"PO No.","type":"text"}'),
  ('INCOMING', 3, 'invoice_no', true, '{"key":"invoice_no","label":"Invoice / Challan No.","type":"text"}'),
  ('INCOMING', 4, 'item', false, '{"key":"item","label":"Item","type":"item","required":true}'),
  ('INCOMING', 5, 'grade_spec', false, '{"key":"grade_spec","label":"Grade / specification","type":"text"}'),
  ('INCOMING', 6, 'heat_batch_no', false, '{"key":"heat_batch_no","label":"Heat / batch no","type":"text"}'),
  ('INCOMING', 7, 'dimensions', false, '{"key":"dimensions","label":"Dimensions","type":"text"}'),
  ('INCOMING', 8, 'sample_qty', true, '{"key":"sample_qty","label":"Sample Qty","type":"number"}'),
  ('INCOMING', 9, 'instrument', true, '{"key":"instrument","label":"Instrument","type":"instrument"}'),
  ('INCOMING', 10, 'drawing_no', true, '{"key":"drawing_no","label":"Drawing No.","type":"text"}'),
  ('INCOMING', 11, 'drawing_revision', true, '{"key":"drawing_revision","label":"Drawing Revision","type":"text"}'),
  ('INCOMING', 12, 'prepared_by', true, '{"key":"prepared_by","label":"Prepared by","type":"text"}'),
  ('INCOMING', 13, 'approved_by', true, '{"key":"approved_by","label":"Approved by","type":"text"}'),

  ('IN_PROCESS', 1, 'part', false, '{"key":"part","label":"Part no / name","type":"item","required":true}'),
  ('IN_PROCESS', 2, 'po_no', true, '{"key":"po_no","label":"PO No.","type":"text"}'),
  ('IN_PROCESS', 3, 'invoice_no', true, '{"key":"invoice_no","label":"Invoice / Challan No.","type":"text"}'),
  ('IN_PROCESS', 4, 'machine', false, '{"key":"machine","label":"Instrument","type":"text","required":true}'),
  ('IN_PROCESS', 5, 'operation', false, '{"key":"operation","label":"Operation","type":"text","required":true}'),
  ('IN_PROCESS', 6, 'sample_qty', true, '{"key":"sample_qty","label":"Sample Qty","type":"number"}'),
  ('IN_PROCESS', 7, 'job_card_no', true, '{"key":"job_card_no","label":"Job Card No.","type":"text"}'),
  ('IN_PROCESS', 8, 'drawing_no', true, '{"key":"drawing_no","label":"Drawing No.","type":"text"}'),
  ('IN_PROCESS', 9, 'drawing_revision', true, '{"key":"drawing_revision","label":"Drawing Revision","type":"text"}'),
  ('IN_PROCESS', 10, 'prepared_by', true, '{"key":"prepared_by","label":"Prepared by","type":"text"}'),
  ('IN_PROCESS', 11, 'approved_by', true, '{"key":"approved_by","label":"Approved by","type":"text"}'),

  ('PRE_DISPATCH', 1, 'customer', false, '{"key":"customer","label":"Customer","type":"customer","required":true}'),
  ('PRE_DISPATCH', 2, 'part', false, '{"key":"part","label":"Part","type":"item","required":true}'),
  ('PRE_DISPATCH', 3, 'po_no', true, '{"key":"po_no","label":"PO No.","type":"text"}'),
  ('PRE_DISPATCH', 4, 'invoice_no', true, '{"key":"invoice_no","label":"Invoice No.","type":"text"}'),
  ('PRE_DISPATCH', 5, 'sample_qty', true, '{"key":"sample_qty","label":"Sample Qty","type":"number"}'),
  ('PRE_DISPATCH', 6, 'job_card_no', true, '{"key":"job_card_no","label":"Job Card No.","type":"text"}'),
  ('PRE_DISPATCH', 7, 'drawing_no', true, '{"key":"drawing_no","label":"Drawing No.","type":"text"}'),
  ('PRE_DISPATCH', 8, 'drawing_revision', true, '{"key":"drawing_revision","label":"Drawing Revision","type":"text"}'),
  ('PRE_DISPATCH', 9, 'prepared_by', true, '{"key":"prepared_by","label":"Prepared by","type":"text"}'),
  ('PRE_DISPATCH', 10, 'approved_by', true, '{"key":"approved_by","label":"Approved by","type":"text"}'),

  ('ISIR', 1, 'supplier', false, '{"key":"supplier","label":"Supplier","type":"supplier","required":true}'),
  ('ISIR', 2, 'po_no', true, '{"key":"po_no","label":"PO No.","type":"text"}'),
  ('ISIR', 3, 'invoice_no', true, '{"key":"invoice_no","label":"Invoice / Challan No.","type":"text"}'),
  ('ISIR', 4, 'part_no', false, '{"key":"part_no","label":"Part No. and Part Name","type":"item","required":true}'),
  ('ISIR', 5, 'material_spec', true, '{"key":"material_spec","label":"Material / Part Specification","type":"text"}'),
  ('ISIR', 6, 'revision', false, '{"key":"revision","label":"Drawing Revision","type":"text","required":true}'),
  ('ISIR', 7, 'drawing_no', true, '{"key":"drawing_no","label":"Drawing No.","type":"text"}'),
  ('ISIR', 8, 'sample_qty', true, '{"key":"sample_qty","label":"Sample Qty","type":"number"}'),
  ('ISIR', 9, 'prepared_by', true, '{"key":"prepared_by","label":"Prepared by","type":"text"}'),
  ('ISIR', 10, 'approved_by', true, '{"key":"approved_by","label":"Approved by","type":"text"}');

INSERT INTO "qms_templates" ("code","family","kind","name","customer_id","unit_id","version","status","header_fields","row_config","close_requires","change_reason")
SELECT t."code", t."family", t."kind",
  CASE WHEN t."customer_id" IS NULL AND t."unit_id" IS NULL THEN
    CASE t."kind" WHEN 'INCOMING' THEN 'Incoming RM Sheet' WHEN 'ISIR' THEN 'Supplier ISIR Report' WHEN 'PRE_DISPATCH' THEN 'PDI Report' ELSE t."name" END
  ELSE t."name" END,
  t."customer_id", t."unit_id",
  (SELECT max(x."version") FROM "qms_templates" x WHERE x."code" = t."code") + row_number() OVER (PARTITION BY t."code" ORDER BY t."id"),
  'RETIRED',
  (SELECT jsonb_agg(m.def ORDER BY m.pos, m.at) FROM (
     -- the listed fields, in the listed order
     SELECT CASE WHEN f.field IS NULL THEN r."def" ELSE f.field || jsonb_build_object('label', r."def"->>'label') END AS def, r."pos" AS pos, 0 AS at
       FROM "_qms_rev_fields" r
       LEFT JOIN LATERAL (SELECT a.e AS field FROM jsonb_array_elements(t."header_fields") AS a(e) WHERE a.e->>'key' = r."key" LIMIT 1) f ON true
      WHERE r."kind" = t."kind" AND (f.field IS NOT NULL OR r."add")
     UNION ALL
     -- the form's other fields, except the ones this round removes
     SELECT e.field, 1000, e.at::int
       FROM jsonb_array_elements(t."header_fields") WITH ORDINALITY AS e(field, at)
      WHERE NOT EXISTS (SELECT 1 FROM "_qms_rev_fields" r WHERE r."kind" = t."kind" AND r."key" = e.field->>'key')
        AND e.field->>'key' NOT IN ('reviewed_by','in_charge','priority')
        AND NOT (t."kind" = 'PRE_DISPATCH' AND e.field->>'key' IN ('challan_no','customer_no'))
  ) m),
  -- grid headings; the Zone / item and free-text Tolerance columns go (Specification - / + replaces them)
  (t."row_config" - 'extra')
    || jsonb_build_object('labelHeader', 'Dimension / Parameter', 'readingLabel', 'Sample')
    || COALESCE((SELECT jsonb_build_object('extra', jsonb_agg(x.item))
                   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(t."row_config"->'extra') = 'array' THEN t."row_config"->'extra' ELSE '[]'::jsonb END) AS x(item)
                  WHERE x.item->>'key' NOT IN ('zone_item','tolerance')
                 HAVING count(*) > 0), '{}'::jsonb),
  t."close_requires", 'qms-sheet-revision'
  FROM "qms_templates" t
 WHERE t."status" = 'ACTIVE' AND t."kind" IN ('INCOMING','IN_PROCESS','PRE_DISPATCH','ISIR');

UPDATE "qms_templates" SET "status" = 'RETIRED'
 WHERE "status" = 'ACTIVE' AND "kind" IN ('INCOMING','IN_PROCESS','PRE_DISPATCH','ISIR') AND "change_reason" IS DISTINCT FROM 'qms-sheet-revision';
UPDATE "qms_templates" SET "status" = 'ACTIVE' WHERE "change_reason" = 'qms-sheet-revision';

DROP TABLE "_qms_rev_fields";
