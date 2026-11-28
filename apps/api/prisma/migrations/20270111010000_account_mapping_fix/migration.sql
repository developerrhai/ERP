-- Default-account mappings seeded by phases 16-18 pointed at the wrong ledgers (for example gratuity at Output CGST and
-- project labour at Customs Duty). A row is changed only while it still holds the wrong seeded account, so any choice an
-- accountant has already made is kept. Journals already posted are NOT touched: see docs/ERP_RULES.md.
UPDATE account_defaults d
   SET account_id = good.id, updated_at = now()
  FROM (VALUES
          ('GRATUITY_PROVISION',        '2301', '2501'),
          ('EMPLOYEE_LOAN',             '1503', '1506'),
          ('PROJECT_LABOUR_COST',       '5112', '5104'),
          ('LABOUR_COST_ABSORBED',      '5113', '6101'),
          ('AMC_SERVICE_COST',          '5114', '5110'),
          ('SERVICE_COST',              '5115', '5101'),
          ('WARRANTY_COST',             '6218', '6235'),
          ('WARRANTY_COST_RECOVERY',    '4205', '6235'),
          ('SUPPLIER_CLAIM_RECEIVABLE', '1205', '2101'),
          ('VEHICLE_RM_EXPENSE',        '6220', '6212'),
          ('FLEET_FUEL_EXPENSE',        '6219', '6221'),
          ('FREIGHT_EXPENSE',           '6221', '6231')
       ) AS m(key, wrong_code, right_code)
  JOIN accounts bad ON bad.code = m.wrong_code
  JOIN accounts good ON good.code = m.right_code
 WHERE d.key = m.key AND d.account_id = bad.id;

UPDATE posting_rules
   SET account_ref = CASE line_key WHEN 'GRATUITY_PROVISION' THEN '2501' ELSE '1506' END, updated_at = now()
 WHERE account_selector = 'FIXED_CODE'
   AND ((line_key = 'GRATUITY_PROVISION' AND account_ref = '2301') OR (line_key = 'EMPLOYEE_LOAN' AND account_ref = '1503'));
