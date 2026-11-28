-- A usage decision taken on the goods-receipt screen released the stock but left the line's inspection lot open.
-- Close those lots with the quantities already recorded on the receipt line. Stock and accounts are not touched.
UPDATE qms_inspections t
   SET status = 'Decided',
       decision = CASE WHEN l.rejected_qty = 0 THEN 'ACCEPTED'
                       WHEN l.accepted_qty = 0 THEN 'REJECTED'
                       ELSE 'PARTIAL' END,
       decision_note = COALESCE(l.reject_reason, 'Decided on the goods receipt screen'),
       lot_qty = l.received_qty,
       accepted_qty = l.accepted_qty,
       rejected_qty = l.rejected_qty,
       decided_at = now(),
       updated_at = now(),
       version = t.version + 1
  FROM goods_receipt_lines l
 WHERE t.source_type = 'GRN_LINE'
   AND t.source_id = l.id
   AND t.status IN ('Draft', 'Submitted')
   AND t.deleted_at IS NULL
   AND l.qc_state = 'DONE';
