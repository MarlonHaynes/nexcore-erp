-- 001: Core business entities.
--
-- Conventions used throughout:
--   * Money is NUMERIC(14,2). Binary floats cannot represent 0.10 exactly, and
--     accounting must balance to the cent, so all money math happens in SQL.
--   * IDs are identity columns (backed by sequences). Unlike "max(id) + 1",
--     sequences never hand the same number to two concurrent transactions.
--   * Document tables start their sequences at 1001 / 2001 / 3001 so numbers
--     like SO-1001, PO-2001, INV-3001 are recognisable at a glance.
--   * Business rules that must ALWAYS hold are CHECK / FOREIGN KEY constraints,
--     so they hold no matter which code path (or a manual psql session) writes.

CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'staff')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Single-row table: the boolean primary key can only ever be TRUE.
CREATE TABLE settings (
  id                    boolean PRIMARY KEY DEFAULT true CHECK (id),
  company_name          text NOT NULL,
  company_email         text NOT NULL DEFAULT '',
  company_phone         text NOT NULL DEFAULT '',
  company_address       text NOT NULL DEFAULT '',
  currency              char(3) NOT NULL DEFAULT 'CAD',
  tax_rate              numeric(5,2) NOT NULL DEFAULT 13 CHECK (tax_rate BETWEEN 0 AND 100),
  default_payment_terms integer NOT NULL DEFAULT 30 CHECK (default_payment_terms > 0),
  fiscal_year_start     char(2) NOT NULL DEFAULT '01',
  low_stock_alert       boolean NOT NULL DEFAULT true,
  email_notifications   boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE customers (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL,
  email      text NOT NULL,
  phone      text NOT NULL DEFAULT '',
  address    text NOT NULL DEFAULT '',
  industry   text NOT NULL DEFAULT '',
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  notes      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE suppliers (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           text NOT NULL,
  contact        text NOT NULL,
  email          text NOT NULL,
  phone          text NOT NULL DEFAULT '',
  address        text NOT NULL DEFAULT '',
  lead_time_days integer NOT NULL DEFAULT 7 CHECK (lead_time_days >= 0),
  payment_terms  text NOT NULL DEFAULT 'Net-30',
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  notes          text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku         text NOT NULL UNIQUE,
  name        text NOT NULL,
  category    text NOT NULL,
  description text NOT NULL DEFAULT '',
  barcode     text NOT NULL DEFAULT '',
  price       numeric(12,2) NOT NULL CHECK (price >= 0),
  cost        numeric(12,2) NOT NULL CHECK (cost >= 0),
  -- Stock can never go negative: shipping more than is on hand fails here
  -- even if application code has a bug.
  qty_on_hand integer NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  min_stock   integer NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  supplier_id integer REFERENCES suppliers (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Append-only audit trail of every stock change. products.qty_on_hand is the
-- fast "current value"; this table explains how it got there.
CREATE TABLE stock_movements (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id integer NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  qty_change integer NOT NULL CHECK (qty_change <> 0),
  reason     text NOT NULL CHECK (reason IN ('opening', 'adjustment', 'purchase_receipt', 'sales_shipment')),
  unit_cost  numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  ref_type   text,
  ref_id     integer,
  moved_on   date NOT NULL DEFAULT CURRENT_DATE,
  created_by integer REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_product_idx ON stock_movements (product_id, moved_on);

-- ── Sales ────────────────────────────────────────────────────────────────────
CREATE TABLE sales_orders (
  id           integer GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
  customer_id  integer NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'shipped', 'invoiced')),
  order_date   date NOT NULL DEFAULT CURRENT_DATE,
  notes        text NOT NULL DEFAULT '',
  created_by   integer REFERENCES users (id) ON DELETE SET NULL,
  confirmed_on date,
  shipped_on   date,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sales_orders_customer_idx ON sales_orders (customer_id);

CREATE TABLE sales_order_items (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sales_order_id integer NOT NULL REFERENCES sales_orders (id) ON DELETE CASCADE,
  product_id     integer NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  qty            integer NOT NULL CHECK (qty > 0),
  unit_price     numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  -- Computed by the database, so a line total can never disagree with qty × price.
  line_total     numeric(14,2) GENERATED ALWAYS AS (qty * unit_price) STORED
);
CREATE INDEX sales_order_items_order_idx ON sales_order_items (sales_order_id);

-- ── Purchasing ───────────────────────────────────────────────────────────────
CREATE TABLE purchase_orders (
  id          integer GENERATED ALWAYS AS IDENTITY (START WITH 2001) PRIMARY KEY,
  supplier_id integer NOT NULL REFERENCES suppliers (id) ON DELETE RESTRICT,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'received')),
  order_date  date NOT NULL DEFAULT CURRENT_DATE,
  notes       text NOT NULL DEFAULT '',
  created_by  integer REFERENCES users (id) ON DELETE SET NULL,
  sent_on     date,
  received_on date,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_orders_supplier_idx ON purchase_orders (supplier_id);

CREATE TABLE purchase_order_items (
  id                integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_order_id integer NOT NULL REFERENCES purchase_orders (id) ON DELETE CASCADE,
  product_id        integer NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  qty               integer NOT NULL CHECK (qty > 0),
  unit_cost         numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_total        numeric(14,2) GENERATED ALWAYS AS (qty * unit_cost) STORED
);
CREATE INDEX purchase_order_items_po_idx ON purchase_order_items (purchase_order_id);

-- ── Invoices & payments ──────────────────────────────────────────────────────
CREATE TABLE invoices (
  id             integer GENERATED ALWAYS AS IDENTITY (START WITH 3001) PRIMARY KEY,
  -- UNIQUE: one invoice per sales order, enforced even under concurrent requests.
  sales_order_id integer NOT NULL UNIQUE REFERENCES sales_orders (id) ON DELETE RESTRICT,
  customer_id    integer NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  issue_date     date NOT NULL,
  due_date       date NOT NULL,
  subtotal       numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  tax_rate       numeric(5,2) NOT NULL CHECK (tax_rate BETWEEN 0 AND 100),
  tax_amount     numeric(14,2) NOT NULL CHECK (tax_amount >= 0),
  total          numeric(14,2) NOT NULL,
  notes          text NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (due_date >= issue_date),
  CHECK (total = subtotal + tax_amount)
);
CREATE INDEX invoices_customer_idx ON invoices (customer_id);

-- One table for money in (customer pays an invoice) and money out (we pay a
-- supplier for a PO). Exactly one of the two foreign keys must be set.
CREATE TABLE payments (
  id                integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id        integer REFERENCES invoices (id) ON DELETE RESTRICT,
  purchase_order_id integer REFERENCES purchase_orders (id) ON DELETE RESTRICT,
  payment_date      date NOT NULL DEFAULT CURRENT_DATE,
  amount            numeric(14,2) NOT NULL CHECK (amount > 0),
  method            text NOT NULL CHECK (method IN ('bank_transfer', 'cheque', 'credit_card', 'cash')),
  reference         text NOT NULL DEFAULT '',
  created_by        integer REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(invoice_id, purchase_order_id) = 1)
);
CREATE INDEX payments_invoice_idx ON payments (invoice_id);
CREATE INDEX payments_po_idx ON payments (purchase_order_id);
