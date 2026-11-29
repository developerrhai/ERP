-- Our vendor code in the customer's books, printed on the tax invoice next to their GSTIN.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS vendor_code varchar(30);
