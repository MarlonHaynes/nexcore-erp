-- 002: Double-entry general ledger.
--
-- Every financial event is a journal entry made of two or more lines. Each line
-- debits OR credits one account, and an entry's debits must equal its credits.
-- These rules are enforced by the database, not just the API, so no bug or
-- manual query can leave the books unbalanced.

CREATE TABLE accounts (
  id        integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code      text NOT NULL UNIQUE,
  name      text NOT NULL,
  type      text NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  -- System accounts are referenced by automatic postings (e.g. 1200 AR).
  is_system boolean NOT NULL DEFAULT false
);

INSERT INTO accounts (code, name, type, is_system) VALUES
  ('1000', 'Cash',                      'asset',     true),
  ('1200', 'Accounts Receivable',       'asset',     true),
  ('1300', 'Inventory',                 'asset',     true),
  ('2000', 'Accounts Payable',          'liability', true),
  ('2100', 'HST Payable',               'liability', true),
  ('3000', 'Owner''s Capital',          'equity',    true),
  ('4000', 'Sales Revenue',             'revenue',   true),
  ('5000', 'Cost of Goods Sold',        'expense',   true),
  ('5100', 'Inventory Adjustments',     'expense',   true),
  ('6000', 'Rent Expense',              'expense',   false),
  ('6100', 'Payroll Expense',           'expense',   false),
  ('6200', 'Utilities Expense',         'expense',   false),
  ('6300', 'Shipping & Freight',        'expense',   false),
  ('6900', 'Other Operating Expenses',  'expense',   false);

CREATE TABLE journal_entries (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_date        date NOT NULL,
  memo              text NOT NULL,
  source_type       text NOT NULL CHECK (source_type IN (
                      'manual', 'reversal', 'opening_balance', 'inventory_adjustment',
                      'purchase_receipt', 'sales_shipment', 'sales_invoice',
                      'customer_payment', 'supplier_payment')),
  source_id         integer,
  -- A reversal points at the entry it cancels; UNIQUE stops reversing twice.
  reverses_entry_id bigint UNIQUE REFERENCES journal_entries (id),
  created_by        integer REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((source_type = 'reversal') = (reverses_entry_id IS NOT NULL))
);
CREATE INDEX journal_entries_date_idx ON journal_entries (entry_date);

-- Idempotency: a business document (shipment, invoice, payment…) can post to
-- the ledger at most once. Even if two requests race, the second INSERT fails.
CREATE UNIQUE INDEX journal_entries_one_posting_per_source
  ON journal_entries (source_type, source_id)
  WHERE source_id IS NOT NULL;

CREATE TABLE journal_lines (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id   bigint NOT NULL REFERENCES journal_entries (id),
  account_id integer NOT NULL REFERENCES accounts (id) ON DELETE RESTRICT,
  debit      numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit     numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  memo       text NOT NULL DEFAULT '',
  -- Each line is either a debit or a credit, never both and never zero.
  CHECK ((debit > 0) <> (credit > 0))
);
CREATE INDEX journal_lines_entry_idx ON journal_lines (entry_id);
CREATE INDEX journal_lines_account_idx ON journal_lines (account_id);

-- ── Rule 1: every entry balances ─────────────────────────────────────────────
-- Lines are inserted one at a time, so after the first line an entry is
-- *temporarily* unbalanced. A plain trigger would reject that. A CONSTRAINT
-- TRIGGER that is DEFERRABLE INITIALLY DEFERRED runs at COMMIT instead, when
-- all lines exist — and if the entry does not balance, the whole transaction
-- (including the invoice/shipment that caused it) is rolled back.
CREATE FUNCTION assert_journal_entry_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_entry_id bigint;
  v_lines    integer;
  v_debits   numeric;
  v_credits  numeric;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    v_entry_id := NEW.id;
  ELSE
    v_entry_id := NEW.entry_id;
  END IF;

  SELECT count(*), COALESCE(sum(debit), 0), COALESCE(sum(credit), 0)
    INTO v_lines, v_debits, v_credits
    FROM journal_lines
   WHERE entry_id = v_entry_id;

  IF v_lines < 2 THEN
    RAISE EXCEPTION 'Journal entry % must have at least two lines (has %)', v_entry_id, v_lines
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_debits <> v_credits THEN
    RAISE EXCEPTION 'Journal entry % is unbalanced: debits % <> credits %', v_entry_id, v_debits, v_credits
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

-- Fires for each new line…
CREATE CONSTRAINT TRIGGER journal_lines_must_balance
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

-- …and for each new header, so an entry with ZERO lines is also rejected.
CREATE CONSTRAINT TRIGGER journal_entries_must_have_lines
  AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_journal_entry_balanced();

-- ── Rule 2: posted entries are immutable ─────────────────────────────────────
-- Real ledgers are append-only: mistakes are fixed with a reversing entry, so
-- the audit trail shows both the error and the correction. (TRUNCATE, used by
-- the demo-reset tool, does not fire row triggers.)
CREATE FUNCTION forbid_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Posted ledger rows cannot be modified or deleted (%). Post a reversing entry instead.', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER journal_entries_immutable
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

CREATE TRIGGER journal_lines_immutable
  BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();
