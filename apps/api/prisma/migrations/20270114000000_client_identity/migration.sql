-- The client's own name and details on every document, taken from the client's tax invoices. The program shipped with
-- the software vendor's name as the letterhead default. Only blank, placeholder or vendor values are replaced: whatever
-- somebody has typed on the set-up screens stays.

DO $$
DECLARE
  v jsonb;
  n jsonb;
BEGIN
  SELECT "value"::jsonb INTO v FROM "settings" WHERE "key" = 'letterhead';
  IF v IS NULL THEN RETURN; END IF;
  n := v;
  IF COALESCE(v->>'companyName', '') = '' OR v->>'companyName' ILIKE '%rhai%' THEN
    n := n || jsonb_build_object('companyName', 'Sawant Group');
  END IF;
  -- the official name, printed on the tax invoice
  IF COALESCE(v->>'legalName', '') = '' OR v->>'legalName' ILIKE '%rhai%' OR v->>'legalName' ILIKE 'sawant group%' THEN
    n := n || jsonb_build_object('legalName', 'Shree Automotive Industries');
  END IF;
  IF COALESCE(v->>'address', '') = '' OR v->>'address' ILIKE 'configure %' OR v->>'address' ILIKE '%rhai%' THEN
    n := n || jsonb_build_object('address', 'Gat No. 1403, Sonewanewasti, Chikhali Road, Talwade, Pune - 411062, Maharashtra, India');
  END IF;
  IF COALESCE(v->>'email', '') = '' OR v->>'email' ILIKE '%rhai%' THEN
    n := n || jsonb_build_object('email', 'sales@sawantgroup.co.in');
  END IF;
  IF v->>'website' ILIKE '%rhai%' THEN
    n := n || jsonb_build_object('website', '');
  END IF;
  IF COALESCE(v->>'gstin', '') = '' THEN
    n := n || jsonb_build_object('gstin', '27CBXPS3721C1ZC');
  END IF;
  IF COALESCE(v->>'pan', '') = '' THEN
    n := n || jsonb_build_object('pan', 'CBXPS3721C');
  END IF;
  IF COALESCE(v->>'footer', '') = '' OR v->>'footer' ILIKE '%rhai%' THEN
    n := n || jsonb_build_object('footer', 'System-generated document from Sawant Group ERP');
  END IF;
  IF COALESCE(v->>'lutNumber', '') = '' THEN
    n := n || jsonb_build_object('lutNumber', 'AD270126008254F', 'lutValidFrom', '2026-01-05', 'lutValidTo', '2027-01-05');
  END IF;
  IF n <> v THEN
    UPDATE "settings" SET "value" = n, "version" = "version" + 1, "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'letterhead';
  END IF;
END $$;

-- The company and its two plants shown on those invoices. Only on an installation already in use (it has users): a new,
-- empty database keeps its plain starting records.
UPDATE "companies"
   SET "legal_name" = CASE WHEN "legal_name" = 'Sawant Group (Ready Hand)' OR "legal_name" ILIKE '%rhai%' THEN 'Shree Automotive Industries' ELSE "legal_name" END,
       "trade_name" = CASE WHEN "trade_name" ILIKE '%rhai%' THEN 'Sawant Group' ELSE "trade_name" END,
       "gstin" = COALESCE(NULLIF("gstin", ''), '27CBXPS3721C1ZC'),
       "pan" = COALESCE(NULLIF("pan", ''), 'CBXPS3721C'),
       "state_code" = COALESCE(NULLIF("state_code", ''), '27'),
       "version" = "version" + 1,
       "updated_at" = CURRENT_TIMESTAMP
 WHERE EXISTS (SELECT 1 FROM "users");

UPDATE "units"
   SET "address" = COALESCE(NULLIF("address", ''), CASE "code"
         WHEN 'TAL' THEN 'Gat No. 1403, Sonewanewasti, Chikhali Road, Talwade'
         ELSE 'Plot No. PAP-G-14, Chakan Industrial Area, Phase 2, Sawardari' END),
       "city" = COALESCE(NULLIF("city", ''), 'Pune'),
       "pincode" = COALESCE(NULLIF("pincode", ''), CASE "code" WHEN 'TAL' THEN '411062' ELSE '410501' END),
       "state" = COALESCE(NULLIF("state", ''), 'Maharashtra'),
       "state_code" = COALESCE(NULLIF("state_code", ''), '27'),
       "gstin" = COALESCE(NULLIF("gstin", ''), '27CBXPS3721C1ZC'),
       "version" = "version" + 1,
       "updated_at" = CURRENT_TIMESTAMP
 WHERE "code" IN ('TAL', 'SAW') AND EXISTS (SELECT 1 FROM "users");
