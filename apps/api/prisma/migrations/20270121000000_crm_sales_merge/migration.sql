-- CRM + Sales merge (client SRS of Dec 2026): Customer Master division and contact department, RFQ line items,
-- PO number per order line, quotation BOM & costing, and the CONWIP card of a project. Additive only.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "division" VARCHAR(100);
ALTER TABLE "customer_contacts" ADD COLUMN IF NOT EXISTS "department" VARCHAR(80);
ALTER TABLE "sales_order_lines" ADD COLUMN IF NOT EXISTS "customer_po_no" VARCHAR(60);

CREATE TABLE IF NOT EXISTS sales_enquiry_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id  uuid NOT NULL REFERENCES sales_enquiries(id) ON DELETE CASCADE,
  line_no     int NOT NULL,
  item_id     uuid REFERENCES items(id),
  part_no     text,
  description text NOT NULL,
  qty         numeric(18,3) NOT NULL CHECK (qty > 0),
  UNIQUE (enquiry_id, line_no)
);

-- the rates of a costing sheet; one row per customer format, editable on the screen
CREATE TABLE IF NOT EXISTS costing_profiles (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL UNIQUE,
  rates         jsonb NOT NULL,
  is_default    boolean NOT NULL DEFAULT false,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by_id uuid
);

-- BOM and costing of one quotation line (the part or main assembly being quoted)
CREATE TABLE IF NOT EXISTS quotation_costings (
  quotation_id  uuid NOT NULL REFERENCES sales_quotations(id) ON DELETE CASCADE,
  line_no       int NOT NULL,
  profile_name  text NOT NULL,
  rates         jsonb NOT NULL,
  rows          jsonb NOT NULL,
  totals        jsonb NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by_id uuid,
  PRIMARY KEY (quotation_id, line_no)
);

CREATE TABLE IF NOT EXISTS conwip_cards (
  project_id    uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  data          jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by_id uuid
);

-- Starting rates read from the client's three quotation workbooks. All of them can be edited.
INSERT INTO costing_profiles (name, rates, is_default) VALUES
('Standard', '{"wastagePct":5,"rmRate":68,"scrapRate":30,"laserRate":0.004,"drillRate":10,"tapRate":15,"cuttingRate":3,"bendingRate":5,"fabricationRate":22,"paintingRate":20,"overheadPct":7,"profitPct":10,"iccPct":1,"packingPct":1,"assemblyPct":2}', true),
('Atlas format', '{"wastagePct":5,"rmRate":68,"scrapRate":30,"laserRate":0.004,"drillRate":10,"tapRate":15,"cuttingRate":3,"bendingRate":5,"fabricationRate":22,"paintingRate":20,"overheadPct":7,"profitPct":10,"iccPct":1,"packingPct":0,"assemblyPct":0}', false),
('Sandvik format', '{"wastagePct":20,"rmRate":85,"scrapRate":32,"laserRate":0.008,"drillRate":10,"tapRate":15,"cuttingRate":3,"bendingRate":6,"fabricationRate":28,"paintingRate":35,"overheadPct":10,"profitPct":12,"iccPct":1,"packingPct":3,"assemblyPct":3}', false),
('Wirtgen format', '{"wastagePct":20,"rmRate":83,"scrapRate":30,"laserRate":0.006,"drillRate":10,"tapRate":15,"cuttingRate":3,"bendingRate":6,"fabricationRate":0,"paintingRate":35,"overheadPct":7,"profitPct":10,"iccPct":1,"packingPct":3,"assemblyPct":0}', false)
ON CONFLICT (name) DO NOTHING;
