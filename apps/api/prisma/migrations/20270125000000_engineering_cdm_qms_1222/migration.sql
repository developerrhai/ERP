-- Engineering / CDM / RFQ update 1221 and QA audit 1222: ensure Engineering department exists before inserting module_controls.
INSERT INTO "departments" ("id", "code", "name", "updated_at")
SELECT gen_random_uuid(), 'ENGI', 'Engineering', now()
WHERE NOT EXISTS (SELECT 1 FROM "departments" WHERE "name" = 'Engineering' OR "code" = 'ENGI');

-- control rows for the new pages (no approval loop on them).
INSERT INTO "module_controls" ("page_id","owner_department","approval_required","updated_at")
VALUES ('eng-dn-tracker','Engineering',false,now()),
       ('eng-drawing-revision','Engineering',false,now()),
       ('eng-ebom','Engineering',false,now()),
       ('eng-bom-revision','Engineering',false,now()),
       ('mfg-material-issue','Production',false,now())
ON CONFLICT ("page_id") DO NOTHING;
