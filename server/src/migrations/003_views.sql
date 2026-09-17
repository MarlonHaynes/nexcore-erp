-- 003: Derived views.
--
-- Totals, balances and statuses like "overdue" are COMPUTED from source rows
-- rather than stored. A stored "overdue" flag goes stale the moment a due date
-- passes (the old localStorage app needed checkOverdue() to patch it up); a
-- view is always correct when you read it.

CREATE VIEW sales_order_totals AS
SELECT so.id AS sales_order_id,
       count(i.id)::integer                AS item_count,
       COALESCE(sum(i.line_total), 0)::numeric(14,2) AS subtotal
  FROM sales_orders so
  LEFT JOIN sales_order_items i ON i.sales_order_id = so.id
 GROUP BY so.id;

CREATE VIEW purchase_order_totals AS
SELECT po.id AS purchase_order_id,
       count(i.id)::integer                AS item_count,
       COALESCE(sum(i.line_total), 0)::numeric(14,2) AS total
  FROM purchase_orders po
  LEFT JOIN purchase_order_items i ON i.purchase_order_id = po.id
 GROUP BY po.id;

CREATE VIEW invoice_balances AS
SELECT inv.id AS invoice_id,
       COALESCE(p.paid, 0)::numeric(14,2)              AS amount_paid,
       (inv.total - COALESCE(p.paid, 0))::numeric(14,2) AS balance,
       p.last_payment_date,
       CASE
         WHEN inv.total - COALESCE(p.paid, 0) <= 0 THEN 'paid'
         WHEN inv.due_date < CURRENT_DATE           THEN 'overdue'
         WHEN COALESCE(p.paid, 0) > 0               THEN 'partial'
         ELSE 'unpaid'
       END AS status
  FROM invoices inv
  LEFT JOIN LATERAL (
         SELECT sum(amount) AS paid, max(payment_date) AS last_payment_date
           FROM payments
          WHERE invoice_id = inv.id
       ) p ON true;

-- What we owe suppliers: only RECEIVED purchase orders create a payable.
CREATE VIEW purchase_order_balances AS
SELECT po.id AS purchase_order_id,
       t.total,
       COALESCE(p.paid, 0)::numeric(14,2)            AS amount_paid,
       (t.total - COALESCE(p.paid, 0))::numeric(14,2) AS balance,
       p.last_payment_date
  FROM purchase_orders po
  JOIN purchase_order_totals t ON t.purchase_order_id = po.id
  LEFT JOIN LATERAL (
         SELECT sum(amount) AS paid, max(payment_date) AS last_payment_date
           FROM payments
          WHERE purchase_order_id = po.id
       ) p ON true;
