import { conflict, notFound, unprocessable } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';

// Sales order lifecycle:  draft → confirmed → shipped → invoiced
//
// Each transition is its own function (and endpoint) rather than a generic
// "PATCH status", because each has different rules and side effects:
//   ship    → removes stock, posts COGS   (Dr Cost of Goods Sold / Cr Inventory)
//   invoice → creates the invoice, posts  (Dr Accounts Receivable / Cr Revenue, Cr HST Payable)
//
// Every function takes a transaction client, so the status change, the stock
// change and the journal entry commit together or not at all.
// `opts.date` lets the demo seed backdate documents; the API always uses today.

const ORDER_SELECT = `
  SELECT so.id, so.customer_id, c.name AS customer_name, so.status, so.order_date AS date,
         so.notes, so.created_by, so.confirmed_on, so.shipped_on, so.created_at,
         t.item_count, t.subtotal,
         inv.id AS invoice_id
    FROM sales_orders so
    JOIN customers c ON c.id = so.customer_id
    JOIN sales_order_totals t ON t.sales_order_id = so.id
    LEFT JOIN invoices inv ON inv.sales_order_id = so.id`;

export function listSalesOrders(db, { customerId } = {}) {
  return db.query(
    `${ORDER_SELECT} WHERE ($1::int IS NULL OR so.customer_id = $1) ORDER BY so.id DESC`,
    [customerId ?? null],
  );
}

export async function getSalesOrder(db, id) {
  const order = await db.one(`${ORDER_SELECT} WHERE so.id = $1`, [id]);
  if (!order) throw notFound('Sales order');
  order.items = await db.query(
    `SELECT i.id, i.product_id, p.name AS product_name, p.sku, i.qty, i.unit_price, i.line_total
       FROM sales_order_items i JOIN products p ON p.id = i.product_id
      WHERE i.sales_order_id = $1 ORDER BY i.id`,
    [id],
  );
  return order;
}

/** Locks the order row (SELECT … FOR UPDATE) and checks it is in the expected status. */
async function lockOrder(tx, id, expectedStatus, action) {
  const order = await tx.one('SELECT id, status, customer_id FROM sales_orders WHERE id = $1 FOR UPDATE', [id]);
  if (!order) throw notFound('Sales order');
  if (order.status !== expectedStatus) {
    // Two users clicking "Ship" at the same time: the second waits on the row
    // lock, then sees status = 'shipped' here and gets a 409 instead of
    // shipping (and removing stock) twice.
    throw conflict(`SO-${id} is ${order.status}; only ${expectedStatus} orders can be ${action}.`);
  }
  return order;
}

export async function assertProductsExist(tx, productIds) {
  const unique = [...new Set(productIds)];
  const found = await tx.one('SELECT count(*)::int AS n FROM products WHERE id = ANY($1::int[])', [unique]);
  if (found.n !== unique.length) throw unprocessable('One or more line items reference a product that does not exist.');
}

export async function createSalesOrder(tx, { customerId, notes = '', items }, user, opts = {}) {
  const customer = await tx.one('SELECT status FROM customers WHERE id = $1', [customerId]);
  if (!customer) throw unprocessable('Customer does not exist.');
  if (customer.status !== 'active') throw unprocessable('Cannot create an order for an inactive customer.');
  await assertProductsExist(tx, items.map((i) => i.productId));

  const order = await tx.one(
    `INSERT INTO sales_orders (customer_id, notes, created_by, order_date)
     VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE)) RETURNING id`,
    [customerId, notes, user.id, opts.date ?? null],
  );
  // unnest() turns parallel arrays into rows: one INSERT for all line items.
  await tx.query(
    `INSERT INTO sales_order_items (sales_order_id, product_id, qty, unit_price)
     SELECT $1, * FROM unnest($2::int[], $3::int[], $4::numeric[])`,
    [order.id, items.map((i) => i.productId), items.map((i) => i.qty), items.map((i) => i.unitPrice)],
  );
  return order;
}

export async function confirmSalesOrder(tx, id, user, opts = {}) {
  await lockOrder(tx, id, 'draft', 'confirmed');
  await tx.query(
    `UPDATE sales_orders SET status = 'confirmed', confirmed_on = COALESCE($2::date, CURRENT_DATE) WHERE id = $1`,
    [id, opts.date ?? null],
  );
}

export async function shipSalesOrder(tx, id, user, opts = {}) {
  await lockOrder(tx, id, 'confirmed', 'shipped');

  // Lock the affected product rows in id order. Locking in a consistent order
  // means two concurrent shipments can't deadlock waiting on each other.
  const lines = await tx.query(
    `SELECT p.id, p.sku, p.name, p.qty_on_hand, p.cost, need.qty
       FROM (SELECT product_id, sum(qty)::int AS qty
               FROM sales_order_items WHERE sales_order_id = $1 GROUP BY product_id) need
       JOIN products p ON p.id = need.product_id
      ORDER BY p.id
        FOR UPDATE OF p`,
    [id],
  );

  const shortages = lines.filter((l) => l.qtyOnHand < l.qty);
  if (shortages.length) {
    throw conflict(
      `Cannot ship SO-${id}: insufficient stock.`,
      shortages.map((s) => ({ sku: s.sku, name: s.name, onHand: s.qtyOnHand, required: s.qty })),
    );
  }

  const shippedOn = await tx.one('SELECT COALESCE($1::date, CURRENT_DATE) AS d', [opts.date ?? null]);

  await tx.query(
    `UPDATE products p SET qty_on_hand = p.qty_on_hand - need.qty
       FROM (SELECT product_id, sum(qty) AS qty FROM sales_order_items WHERE sales_order_id = $1 GROUP BY product_id) need
      WHERE p.id = need.product_id`,
    [id],
  );
  await tx.query(
    `INSERT INTO stock_movements (product_id, qty_change, reason, unit_cost, ref_type, ref_id, moved_on, created_by)
     SELECT i.product_id, -sum(i.qty), 'sales_shipment', p.cost, 'sales_order', $1, $2, $3
       FROM sales_order_items i JOIN products p ON p.id = i.product_id
      WHERE i.sales_order_id = $1
      GROUP BY i.product_id, p.cost`,
    [id, shippedOn.d, user.id],
  );
  await tx.query(`UPDATE sales_orders SET status = 'shipped', shipped_on = $2 WHERE id = $1`, [id, shippedOn.d]);

  // Cost of goods sold at the product's current cost. (Phase 5 replaces this
  // with weighted-average cost.) Computed in SQL: no float arithmetic.
  const { cogs } = await tx.one(
    `SELECT COALESCE(sum(i.qty * p.cost), 0)::numeric(14,2) AS cogs
       FROM sales_order_items i JOIN products p ON p.id = i.product_id
      WHERE i.sales_order_id = $1`,
    [id],
  );
  if (cogs > 0) {
    await postJournalEntry(tx, {
      date: shippedOn.d,
      memo: `Cost of goods shipped — SO-${id}`,
      sourceType: 'sales_shipment',
      sourceId: id,
      createdBy: user.id,
      lines: [
        { account: ACCOUNTS.COGS, debit: cogs },
        { account: ACCOUNTS.INVENTORY, credit: cogs },
      ],
    });
  }
}

export async function invoiceSalesOrder(tx, id, user, opts = {}) {
  await lockOrder(tx, id, 'shipped', 'invoiced');

  // Tax and totals are computed in one SQL statement using NUMERIC and round().
  // Tax rate and payment terms are copied onto the invoice, so changing
  // Settings later never rewrites an invoice that was already issued.
  const invoice = await tx.one(
    `INSERT INTO invoices (sales_order_id, customer_id, issue_date, due_date, subtotal, tax_rate, tax_amount, total)
     SELECT so.id, so.customer_id, d.issue, d.issue + s.default_payment_terms,
            t.subtotal, s.tax_rate, x.tax, t.subtotal + x.tax
       FROM sales_orders so
       JOIN sales_order_totals t ON t.sales_order_id = so.id
      CROSS JOIN settings s
      CROSS JOIN (SELECT COALESCE($2::date, CURRENT_DATE) AS issue) d
      CROSS JOIN LATERAL (SELECT round(t.subtotal * s.tax_rate / 100, 2) AS tax) x
      WHERE so.id = $1
     RETURNING id, customer_id, issue_date, subtotal, tax_amount, total`,
    [id, opts.date ?? null],
  );
  await tx.query(`UPDATE sales_orders SET status = 'invoiced' WHERE id = $1`, [id]);

  const customer = await tx.one('SELECT name FROM customers WHERE id = $1', [invoice.customerId]);
  await postJournalEntry(tx, {
    date: invoice.issueDate,
    memo: `Invoice INV-${invoice.id} — ${customer.name}`,
    sourceType: 'sales_invoice',
    sourceId: invoice.id,
    createdBy: user.id,
    lines: [
      { account: ACCOUNTS.ACCOUNTS_RECEIVABLE, debit: invoice.total },
      { account: ACCOUNTS.SALES_REVENUE, credit: invoice.subtotal },
      { account: ACCOUNTS.HST_PAYABLE, credit: invoice.taxAmount },
    ],
  });
  return invoice;
}

export async function deleteSalesOrder(tx, id) {
  await lockOrder(tx, id, 'draft', 'deleted');
  await tx.query('DELETE FROM sales_orders WHERE id = $1', [id]);
}
