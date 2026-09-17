-- 005: Multi-warehouse stock, weighted-average costing, reorder planning.
--
-- Costing model (company-wide moving average):
--   * Each product carries inventory_value: the total cost of the units on hand.
--   * Average cost = inventory_value / units on hand (all warehouses).
--   * Receipts ADD their actual cost to the value.
--   * Issues (shipments, write-downs) REMOVE value at the average cost, rounded
--     to the cent — and when the last unit leaves, exactly the remaining value
--     is removed. So no rounding residue is ever left behind, and the GL
--     Inventory account (1300) always equals SUM(products.inventory_value).
--   * The average is company-wide, not per warehouse, so moving stock between
--     warehouses never changes its value and posts nothing to the ledger.
--
-- This migration upgrades existing data in place (see "Backfill" below).

-- ── Warehouses ───────────────────────────────────────────────────────────────
CREATE TABLE warehouses (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code       text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,10}$'),
  name       text NOT NULL,
  address    text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (is_default AND NOT active)) -- the default warehouse can't be deactivated
);
-- At most one row can have is_default = true.
CREATE UNIQUE INDEX warehouses_single_default ON warehouses (is_default) WHERE is_default;

INSERT INTO warehouses (code, name, address, is_default)
SELECT 'MAIN', 'Main Warehouse', company_address, true FROM settings
UNION ALL
SELECT 'MAIN', 'Main Warehouse', '', true WHERE NOT EXISTS (SELECT 1 FROM settings);

-- ── Stock per product per warehouse ──────────────────────────────────────────
CREATE TABLE stock_levels (
  product_id   integer NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  warehouse_id integer NOT NULL REFERENCES warehouses (id) ON DELETE RESTRICT,
  qty_on_hand  integer NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  PRIMARY KEY (product_id, warehouse_id)
);

INSERT INTO stock_levels (product_id, warehouse_id, qty_on_hand)
SELECT p.id, w.id, p.qty_on_hand
  FROM products p CROSS JOIN warehouses w
 WHERE w.is_default AND p.qty_on_hand > 0;

-- ── Products: value and reorder settings ─────────────────────────────────────
-- `cost` keeps its column name but now means "last purchase cost": the
-- default price on new POs and the valuation used when stock is zero.
-- `min_stock` is the reorder point; reorder_qty is how much extra to order.
ALTER TABLE products
  ADD COLUMN inventory_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (inventory_value >= 0),
  ADD COLUMN reorder_qty integer NOT NULL DEFAULT 0 CHECK (reorder_qty >= 0);

-- ── Stock movements: warehouse, exact value, transfers ───────────────────────
ALTER TABLE stock_movements
  ADD COLUMN warehouse_id integer REFERENCES warehouses (id) ON DELETE RESTRICT,
  ADD COLUMN value_change numeric(14,2),
  ALTER COLUMN unit_cost TYPE numeric(14,4);

UPDATE stock_movements
   SET warehouse_id = (SELECT id FROM warehouses WHERE is_default),
       -- Same rounding the Phase 2 postings used, so this reproduces the ledger.
       value_change = sign(qty_change) * round(abs(qty_change) * unit_cost, 2);

ALTER TABLE stock_movements
  ALTER COLUMN warehouse_id SET NOT NULL,
  ALTER COLUMN value_change SET NOT NULL,
  DROP CONSTRAINT stock_movements_reason_check,
  ADD CONSTRAINT stock_movements_reason_check
    CHECK (reason IN ('opening', 'adjustment', 'purchase_receipt', 'sales_shipment', 'transfer_in', 'transfer_out'));

CREATE INDEX stock_movements_warehouse_idx ON stock_movements (warehouse_id, moved_on);

-- ── Backfill product values from their movement history ──────────────────────
-- Every Phase 2 posting to Inventory has a matching movement at the same
-- value, so summing a product's movements reproduces what the ledger holds
-- for that product. Products with no stock must have no value.
UPDATE products p
   SET inventory_value = GREATEST(COALESCE(m.value, 0), 0)
  FROM (SELECT product_id, sum(value_change) AS value FROM stock_movements GROUP BY product_id) m
 WHERE m.product_id = p.id AND p.qty_on_hand > 0;

-- If anything could not be attributed (e.g. value stranded on products that
-- sold out at a different cost, or deleted products), post ONE revaluation
-- entry so that GL Inventory equals the product subledger from here on.
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'manual', 'reversal', 'opening_balance', 'inventory_adjustment', 'inventory_revaluation',
  'purchase_receipt', 'sales_shipment', 'sales_invoice', 'customer_payment', 'supplier_payment'));

DO $$
DECLARE
  v_gl       numeric;
  v_subledger numeric;
  v_diff     numeric;
  v_entry    bigint;
BEGIN
  SELECT COALESCE(sum(l.debit - l.credit), 0) INTO v_gl
    FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE a.code = '1300';
  SELECT COALESCE(sum(inventory_value), 0) INTO v_subledger FROM products;
  v_diff := v_gl - v_subledger;

  IF v_diff <> 0 THEN
    INSERT INTO journal_entries (entry_date, memo, source_type)
    VALUES (CURRENT_DATE, 'Inventory revaluation on adoption of weighted-average costing', 'inventory_revaluation')
    RETURNING id INTO v_entry;

    INSERT INTO journal_lines (entry_id, account_id, debit, credit)
    SELECT v_entry, id,
           CASE WHEN (code = '5100') = (v_diff > 0) THEN abs(v_diff) ELSE 0 END,
           CASE WHEN (code = '1300') = (v_diff > 0) THEN abs(v_diff) ELSE 0 END
      FROM accounts WHERE code IN ('1300', '5100');
  END IF;
END;
$$;

ALTER TABLE products DROP COLUMN qty_on_hand;

-- ── Warehouse on documents ───────────────────────────────────────────────────
ALTER TABLE sales_orders    ADD COLUMN warehouse_id integer REFERENCES warehouses (id) ON DELETE RESTRICT;
ALTER TABLE purchase_orders ADD COLUMN warehouse_id integer REFERENCES warehouses (id) ON DELETE RESTRICT;
UPDATE sales_orders    SET warehouse_id = (SELECT id FROM warehouses WHERE is_default);
UPDATE purchase_orders SET warehouse_id = (SELECT id FROM warehouses WHERE is_default);
ALTER TABLE sales_orders    ALTER COLUMN warehouse_id SET NOT NULL;
ALTER TABLE purchase_orders ALTER COLUMN warehouse_id SET NOT NULL;

-- ── Transfers between warehouses ─────────────────────────────────────────────
CREATE TABLE stock_transfers (
  id                integer GENERATED ALWAYS AS IDENTITY (START WITH 5001) PRIMARY KEY,
  product_id        integer NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  from_warehouse_id integer NOT NULL REFERENCES warehouses (id) ON DELETE RESTRICT,
  to_warehouse_id   integer NOT NULL REFERENCES warehouses (id) ON DELETE RESTRICT,
  qty               integer NOT NULL CHECK (qty > 0),
  note              text NOT NULL DEFAULT '',
  transferred_on    date NOT NULL DEFAULT CURRENT_DATE,
  created_by        integer REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (from_warehouse_id <> to_warehouse_id)
);

-- ── Planning views ───────────────────────────────────────────────────────────
-- On hand across all warehouses, and average cost.
CREATE VIEW product_stock AS
SELECT p.id AS product_id,
       COALESCE(s.qty, 0)::integer AS qty_on_hand,
       p.inventory_value,
       CASE WHEN COALESCE(s.qty, 0) > 0 THEN round(p.inventory_value / s.qty, 4)
            ELSE p.cost END::numeric(14,4) AS avg_cost
  FROM products p
  LEFT JOIN (SELECT product_id, sum(qty_on_hand) AS qty FROM stock_levels GROUP BY product_id) s
         ON s.product_id = p.id;

-- Projected availability for reordering:
--   on hand − committed (confirmed orders not yet shipped) + on order (sent POs not yet received)
CREATE VIEW inventory_position AS
SELECT ps.product_id,
       ps.qty_on_hand,
       COALESCE(c.qty, 0)::integer AS committed,
       COALESCE(o.qty, 0)::integer AS on_order,
       (ps.qty_on_hand - COALESCE(c.qty, 0) + COALESCE(o.qty, 0))::integer AS projected
  FROM product_stock ps
  LEFT JOIN (SELECT i.product_id, sum(i.qty) AS qty
               FROM sales_order_items i JOIN sales_orders so ON so.id = i.sales_order_id
              WHERE so.status = 'confirmed' GROUP BY i.product_id) c ON c.product_id = ps.product_id
  LEFT JOIN (SELECT i.product_id, sum(i.qty) AS qty
               FROM purchase_order_items i JOIN purchase_orders po ON po.id = i.purchase_order_id
              WHERE po.status = 'sent' GROUP BY i.product_id) o ON o.product_id = ps.product_id;
