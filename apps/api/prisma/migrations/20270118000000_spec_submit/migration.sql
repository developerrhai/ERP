-- A specification is written (Draft), sent for an independent check (Submitted) and then Approved.
ALTER TABLE project_specs DROP CONSTRAINT IF EXISTS project_specs_status_check;
ALTER TABLE project_specs ADD CONSTRAINT project_specs_status_check CHECK (status IN ('Draft','Submitted','Approved','Superseded'));
