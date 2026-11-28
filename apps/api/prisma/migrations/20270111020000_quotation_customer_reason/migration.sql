-- Why the customer accepted or (mainly) refused a quotation.
ALTER TABLE sales_quotations ADD COLUMN IF NOT EXISTS customer_remarks text;
