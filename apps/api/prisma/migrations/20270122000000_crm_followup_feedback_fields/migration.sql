-- Demo ERP Add-form fields that CRM follow-ups and customer feedback did not have. All optional, nothing is rewritten.
ALTER TABLE "crm_followups"
  ADD COLUMN "priority" varchar(10) NOT NULL DEFAULT 'Medium',
  ADD COLUMN "next_follow_up" date,
  ADD COLUMN "related_ref" varchar(60),
  ADD COLUMN "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL;
CREATE INDEX "crm_followups_project_idx" ON "crm_followups"("project_id");

ALTER TABLE "crm_feedback"
  ADD COLUMN "channel" varchar(20),
  ADD COLUMN "owner_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  ADD COLUMN "closure_date" date,
  ADD COLUMN "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL;
CREATE INDEX "crm_feedback_owner_idx" ON "crm_feedback"("owner_id");
CREATE INDEX "crm_feedback_project_idx" ON "crm_feedback"("project_id");
