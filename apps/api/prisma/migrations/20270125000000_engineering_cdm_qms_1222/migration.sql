-- Engineering / CDM / RFQ update 1221 and QA audit 1222: control rows for the new pages (no approval loop on them).
INSERT INTO "module_controls" ("page_id","owner_department","approval_required","updated_at")
VALUES ('eng-dn-tracker','Engineering',false,now()),
       ('eng-drawing-revision','Engineering',false,now()),
       ('eng-ebom','Engineering',false,now()),
       ('eng-bom-revision','Engineering',false,now()),
       ('mfg-material-issue','Production',false,now())
ON CONFLICT ("page_id") DO NOTHING;
