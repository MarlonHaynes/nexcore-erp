import { conflict, notFound, unprocessable } from '../lib/httpError.js';
import { assertProductsExist, createSalesOrder } from './salesOrders.js';

// Quote lifecycle (see migrations/004_quotes.sql):
//   create (draft v1) → edit while draft → send (version frozen)
//   → accept | decline → convert (accepted only) → confirmed sales order
//   revise: sent / expired / declined → new draft version copied from the last
//
// "Expired" is derived: a sent quote past valid_until. It can't be accepted,
// but it can be revised with a new validity date.

const QUOTE_SELECT = `
  SELECT q.id, q.customer_id, c.name AS customer_name, q.status, qs.effective_status,
         q.current_version, qs.valid_until, qs.sent_on, qs.item_count, qs.subtotal,
         q.sales_order_id, q.decided_on, q.decision_note, q.created_at, u.name AS created_by_name
    FROM quotes q
    JOIN quote_summaries qs ON qs.quote_id = q.id
    JOIN customers c ON c.id = q.customer_id
    LEFT JOIN users u ON u.id = q.created_by`;

export function listQuotes(db) {
  return db.query(`${QUOTE_SELECT} ORDER BY q.id DESC`);
}

export async function getQuote(db, id) {
  const quote = await db.one(`${QUOTE_SELECT} WHERE q.id = $1`, [id]);
  if (!quote) throw notFound('Quote');
  // Every version with its items, newest first — the full negotiation history.
  quote.versions = await db.query(
    `SELECT v.version, v.valid_until, v.notes, v.change_note, v.sent_on, v.created_at, u.name AS created_by_name,
            COALESCE(sum(i.line_total), 0)::numeric(14,2) AS subtotal,
            COALESCE(json_agg(json_build_object(
              'id', i.id, 'productId', i.product_id, 'productName', p.name, 'sku', p.sku,
              'qty', i.qty, 'unitPrice', i.unit_price, 'lineTotal', i.line_total) ORDER BY i.id)
              FILTER (WHERE i.id IS NOT NULL), '[]') AS items
       FROM quote_versions v
       LEFT JOIN quote_items i ON i.quote_id = v.quote_id AND i.version = v.version
       LEFT JOIN products p ON p.id = i.product_id
       LEFT JOIN users u ON u.id = v.created_by
      WHERE v.quote_id = $1
      GROUP BY v.quote_id, v.version, u.name
      ORDER BY v.version DESC`,
    [id],
  ).then((versions) => versions.map((v) => ({
    ...v,
    // json_agg bypasses pg's NUMERIC parsing; normalise to numbers.
    items: v.items.map((i) => ({ ...i, unitPrice: Number(i.unitPrice), lineTotal: Number(i.lineTotal) })),
  })));
  return quote;
}

/**
 * Locks the quote header. `expired` is evaluated as of `asOf` (the action's
 * date) rather than always "today", so backdated actions are judged by the
 * dates that applied at the time.
 */
async function lockQuote(tx, id, asOf = null) {
  const q = await tx.one('SELECT id, status, customer_id, current_version FROM quotes WHERE id = $1 FOR UPDATE', [id]);
  if (!q) throw notFound('Quote');
  const v = await tx.one(
    `SELECT valid_until, (status = 'sent' AND valid_until < COALESCE($2::date, CURRENT_DATE)) AS expired
       FROM quote_versions v JOIN quotes q ON q.id = v.quote_id AND q.current_version = v.version
      WHERE v.quote_id = $1`,
    [id, asOf],
  );
  return { ...q, validUntil: v.validUntil, expired: v.expired, shownStatus: v.expired ? 'expired' : q.status };
}

/** Checks the stored status (draft/sent/accepted/…); "expired" is a sent quote. */
function requireStatus(q, allowed, action) {
  if (!allowed.includes(q.status)) {
    throw conflict(`Q-${q.id} is ${q.shownStatus}; it can only be ${action} when ${allowed.join(' or ')}.`);
  }
}

async function insertItems(tx, quoteId, version, items) {
  await tx.query(
    `INSERT INTO quote_items (quote_id, version, product_id, qty, unit_price)
     SELECT $1, $2, * FROM unnest($3::int[], $4::int[], $5::numeric[])`,
    [quoteId, version, items.map((i) => i.productId), items.map((i) => i.qty), items.map((i) => i.unitPrice)],
  );
}

async function assertValidUntil(tx, validUntil, opts) {
  const { past } = await tx.one('SELECT $1::date < COALESCE($2::date, CURRENT_DATE) AS past', [validUntil, opts.date ?? null]);
  if (past) throw unprocessable('"Valid until" cannot be in the past.');
}

export async function createQuote(tx, { customerId, validUntil, notes = '', items }, user, opts = {}) {
  const customer = await tx.one('SELECT status FROM customers WHERE id = $1', [customerId]);
  if (!customer) throw unprocessable('Customer does not exist.');
  if (customer.status !== 'active') throw unprocessable('Cannot quote an inactive customer.');
  await assertProductsExist(tx, items.map((i) => i.productId));
  await assertValidUntil(tx, validUntil, opts);

  // current_version → quote_versions is a DEFERRED foreign key, so the header
  // can be inserted before its first version exists.
  const quote = await tx.one(
    `INSERT INTO quotes (customer_id, created_by, created_at)
     VALUES ($1, $2, COALESCE($3::date::timestamptz, now())) RETURNING id`,
    [customerId, user.id, opts.date ?? null],
  );
  await tx.query(
    `INSERT INTO quote_versions (quote_id, version, valid_until, notes, created_by, created_at)
     VALUES ($1, 1, $2, $3, $4, COALESCE($5::date::timestamptz, now()))`,
    [quote.id, validUntil, notes, user.id, opts.date ?? null],
  );
  await insertItems(tx, quote.id, 1, items);
  return quote;
}

/** Edits the current version. Only drafts: once sent, the DB trigger forbids it too. */
export async function updateQuoteDraft(tx, id, { validUntil, notes = '', items }, user, opts = {}) {
  const q = await lockQuote(tx, id, opts.date);
  requireStatus(q, ['draft'], 'edited');
  await assertProductsExist(tx, items.map((i) => i.productId));
  await assertValidUntil(tx, validUntil, opts);

  await tx.query('UPDATE quote_versions SET valid_until = $3, notes = $4 WHERE quote_id = $1 AND version = $2', [id, q.currentVersion, validUntil, notes]);
  await tx.query('DELETE FROM quote_items WHERE quote_id = $1 AND version = $2', [id, q.currentVersion]);
  await insertItems(tx, id, q.currentVersion, items);
}

export async function sendQuote(tx, id, user, opts = {}) {
  const q = await lockQuote(tx, id, opts.date);
  requireStatus(q, ['draft'], 'sent');
  const { past } = await tx.one('SELECT $1::date < COALESCE($2::date, CURRENT_DATE) AS past', [q.validUntil, opts.date ?? null]);
  if (past) throw unprocessable('This version\'s "valid until" date has passed. Edit it before sending.');

  await tx.query(
    'UPDATE quote_versions SET sent_on = COALESCE($3::date, CURRENT_DATE) WHERE quote_id = $1 AND version = $2',
    [id, q.currentVersion, opts.date ?? null],
  );
  await tx.query(`UPDATE quotes SET status = 'sent' WHERE id = $1`, [id]);
}

export async function acceptQuote(tx, id, { note = '' }, user, opts = {}) {
  const q = await lockQuote(tx, id, opts.date);
  if (q.expired) {
    throw unprocessable(`Q-${id} expired on ${q.validUntil}. Revise it with a new validity date before accepting.`);
  }
  requireStatus(q, ['sent'], 'accepted');
  await tx.query(
    `UPDATE quotes SET status = 'accepted', decided_on = COALESCE($2::date, CURRENT_DATE), decision_note = $3 WHERE id = $1`,
    [id, opts.date ?? null, note],
  );
}

export async function declineQuote(tx, id, { note = '' }, user, opts = {}) {
  const q = await lockQuote(tx, id, opts.date);
  requireStatus(q, ['sent'], 'declined'); // includes expired quotes
  await tx.query(
    `UPDATE quotes SET status = 'declined', decided_on = COALESCE($2::date, CURRENT_DATE), decision_note = $3 WHERE id = $1`,
    [id, opts.date ?? null, note],
  );
}

/** Starts the next version as a draft, copying the last version's lines. */
export async function reviseQuote(tx, id, { changeNote, validUntil }, user, opts = {}) {
  const q = await lockQuote(tx, id, opts.date);
  requireStatus(q, ['sent', 'declined'], 'revised'); // "sent" includes expired quotes
  await assertValidUntil(tx, validUntil, opts);
  const next = q.currentVersion + 1;

  await tx.query(
    `INSERT INTO quote_versions (quote_id, version, valid_until, notes, change_note, created_by, created_at)
     SELECT quote_id, $2, $3, notes, $4, $5, COALESCE($6::date::timestamptz, now())
       FROM quote_versions WHERE quote_id = $1 AND version = $7`,
    [id, next, validUntil, changeNote, user.id, opts.date ?? null, q.currentVersion],
  );
  await tx.query(
    `INSERT INTO quote_items (quote_id, version, product_id, qty, unit_price)
     SELECT quote_id, $2, product_id, qty, unit_price FROM quote_items
      WHERE quote_id = $1 AND version = $3 ORDER BY id`,
    [id, next, q.currentVersion],
  );
  await tx.query(
    `UPDATE quotes SET status = 'draft', current_version = $2, decided_on = NULL, decision_note = '' WHERE id = $1`,
    [id, next],
  );
  return { version: next };
}

/**
 * Accepted quote → confirmed sales order, in one transaction. The quote row
 * lock plus the UNIQUE sales_order_id make a double conversion impossible.
 */
export async function convertQuote(tx, id, { warehouseId }, user, opts = {}) {
  const q = await lockQuote(tx, id, opts.date);
  requireStatus(q, ['accepted'], 'converted');

  const items = await tx.query(
    'SELECT product_id, qty, unit_price FROM quote_items WHERE quote_id = $1 AND version = $2 ORDER BY id',
    [id, q.currentVersion],
  );
  const order = await createSalesOrder(tx, {
    customerId: q.customerId,
    warehouseId,
    notes: `From quote Q-${id} v${q.currentVersion}`,
    items,
  }, user, { date: opts.date, status: 'confirmed' });

  await tx.query(`UPDATE quotes SET status = 'converted', sales_order_id = $2 WHERE id = $1`, [id, order.id]);
  return order;
}

export async function deleteQuote(tx, id) {
  const q = await lockQuote(tx, id);
  const { everSent } = await tx.one('SELECT bool_or(sent_on IS NOT NULL) AS ever_sent FROM quote_versions WHERE quote_id = $1', [id]);
  if (q.status !== 'draft' || everSent) {
    throw conflict('Only quotes that were never sent can be deleted. Decline it instead to keep the history.');
  }
  await tx.query('DELETE FROM quotes WHERE id = $1', [id]);
}
