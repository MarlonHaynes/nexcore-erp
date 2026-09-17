-- 004: Quotes with immutable versions (quote-to-cash).
--
-- A quote is a header plus numbered versions. While a version is a draft it
-- can be edited; the moment it is SENT to the customer it is frozen, because
-- it is now a record of what was offered. Changing a sent quote means creating
-- the next version ("revise"), so the full negotiation history is preserved.
--
-- Lifecycle:  draft → sent → accepted → converted (to a sales order)
--                         ↘ declined
-- "Expired" is not stored: a sent quote whose valid_until has passed is
-- reported as expired by the quote_summaries view (same idea as invoice overdue).

CREATE TABLE quotes (
  id              integer GENERATED ALWAYS AS IDENTITY (START WITH 4001) PRIMARY KEY,
  customer_id     integer NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  status          text NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'converted')),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  -- UNIQUE: a quote converts to at most one sales order, even under a race.
  sales_order_id  integer UNIQUE REFERENCES sales_orders (id) ON DELETE RESTRICT,
  decided_on      date,
  decision_note   text NOT NULL DEFAULT '',
  created_by      integer REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'converted') = (sales_order_id IS NOT NULL)),
  CHECK ((status IN ('accepted', 'declined', 'converted')) = (decided_on IS NOT NULL))
);
CREATE INDEX quotes_customer_idx ON quotes (customer_id);

CREATE TABLE quote_versions (
  quote_id    integer NOT NULL REFERENCES quotes (id) ON DELETE CASCADE,
  version     integer NOT NULL CHECK (version >= 1),
  valid_until date NOT NULL,
  notes       text NOT NULL DEFAULT '',
  change_note text NOT NULL DEFAULT '', -- why this revision was made
  sent_on     date,                     -- set once; after that the version is frozen
  created_by  integer REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (quote_id, version)
);

-- The header's current_version must point at a real version. The FK is
-- DEFERRABLE because the quote row is inserted before its first version row
-- exists; the check runs at COMMIT when both are present.
ALTER TABLE quotes
  ADD CONSTRAINT quotes_current_version_fk
  FOREIGN KEY (id, current_version) REFERENCES quote_versions (quote_id, version)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE quote_items (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_id   integer NOT NULL,
  version    integer NOT NULL,
  product_id integer NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  qty        integer NOT NULL CHECK (qty > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(14,2) GENERATED ALWAYS AS (qty * unit_price) STORED,
  FOREIGN KEY (quote_id, version) REFERENCES quote_versions (quote_id, version) ON DELETE CASCADE
);
CREATE INDEX quote_items_version_idx ON quote_items (quote_id, version);

-- ── Sent versions are frozen ─────────────────────────────────────────────────
CREATE FUNCTION forbid_sent_quote_version_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_sent date;
BEGIN
  IF TG_TABLE_NAME = 'quote_versions' THEN
    -- Allow the single transition that marks a version as sent.
    IF TG_OP = 'UPDATE' AND OLD.sent_on IS NULL THEN
      RETURN NEW;
    END IF;
    v_sent := OLD.sent_on;
  ELSE
    SELECT sent_on INTO v_sent FROM quote_versions
     WHERE quote_id = COALESCE(NEW.quote_id, OLD.quote_id) AND version = COALESCE(NEW.version, OLD.version);
  END IF;

  IF v_sent IS NOT NULL THEN
    RAISE EXCEPTION 'Quote version was sent to the customer on % and cannot be changed. Create a revision instead.', v_sent
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER quote_versions_frozen_once_sent
  BEFORE UPDATE OR DELETE ON quote_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_quote_version_change();

CREATE TRIGGER quote_items_frozen_once_sent
  BEFORE INSERT OR UPDATE OR DELETE ON quote_items
  FOR EACH ROW EXECUTE FUNCTION forbid_sent_quote_version_change();

-- ── Derived view ─────────────────────────────────────────────────────────────
CREATE VIEW quote_summaries AS
SELECT q.id AS quote_id,
       v.valid_until,
       v.sent_on,
       CASE WHEN q.status = 'sent' AND v.valid_until < CURRENT_DATE THEN 'expired'
            ELSE q.status END AS effective_status,
       COALESCE(t.item_count, 0)::integer AS item_count,
       COALESCE(t.subtotal, 0)::numeric(14,2) AS subtotal
  FROM quotes q
  JOIN quote_versions v ON v.quote_id = q.id AND v.version = q.current_version
  LEFT JOIN LATERAL (
         SELECT count(*) AS item_count, sum(line_total) AS subtotal
           FROM quote_items i
          WHERE i.quote_id = q.id AND i.version = q.current_version
       ) t ON true;
