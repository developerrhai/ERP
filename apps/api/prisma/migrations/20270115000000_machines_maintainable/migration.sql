-- The "New machine" form sent "needs maintenance = no" unless the box was ticked (it started unticked, and Edit showed it
-- unticked too), so machines were missing from the PM plan, breakdown and downtime lists. A machine or equipment in
-- service needs maintenance; one that really does not can be unticked again on its Edit form.
UPDATE "assets"
   SET "is_maintainable" = true, "updated_at" = now()
 WHERE "asset_kind" IN ('MACHINE', 'EQUIPMENT')
   AND NOT "is_maintainable"
   AND "status" <> 'DISPOSED'
   AND "deleted_at" IS NULL;
