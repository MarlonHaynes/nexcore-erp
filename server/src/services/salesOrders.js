import { conflict, notFound, unprocessable } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';
import { getWarehouse, issueStock, lockProducts } from './inventory.js';

// Sales order lifecycle:  draft → confirmed → shipped → invoiced
//
// Each transition is its own function (and endpoint) rather than a generic
// "PATCH status", because each has different rules and side effects:
//   ship    → removes stock from the order's warehouse at weighted-average
//             cost, posts COGS           (Dr Cost of Goods Sold / Cr Inventory)
//   invoice → creates the invoice, posts  (Dr Accounts Receivable / Cr Revenue, Cr HST Payable)
//
// Every function takes a transaction client, so the status change, the stock
// change and the journal entry commit together or not at all.
// `opts.date` lets the demo seed backdate documents; the API always uses today.

const ORDER_SELECT = `
  SELECT so.id, so.customer_id, c.name AS customer_name, so.status, so.order_date AS date,
         so.notes, so.created_by, so.confirmed_on, so.shipped_on, so.created_at,
         so.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         t.item_count, t.subtotal,
         inv.id AS invoice_id,
         q.id AS quote_id, q.current_version AS quote_version
    FROM sales_orders so
    JOIN customers c ON c.id = so.customer_id
    JOIN warehouses w ON w.id = so.warehouse_id
    JOIN sales_order_totals t ON t.sales_order_id = so.id
    LEFT JOIN invoices inv ON inv.sales_order_id = so.id
    LEFT JOIN quotes q ON q.sales_order_id = so.id`;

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

export async function createSalesOrder(tx, { customerId, warehouseId, notes = '', items }, user, opts = {}) {
  const customer = await tx.one('SELECT status FROM customers WHERE id = $1', [customerId]);
  if (!customer) throw unprocessable('Customer does not exist.');
  if (customer.status !== 'active') throw unprocessable('Cannot create an order for an inactive customer.');
  await assertProductsExist(tx, items.map((i) => i.productId));
  const warehouse = await getWarehouse(tx, warehouseId);

  const order = await tx.one(
    `INSERT INTO sales_orders (customer_id, warehouse_id, notes, created_by, order_date, status, confirmed_on)
     VALUES ($1, $2, $3, $4, COALESCE($5::date, CURRENT_DATE), $6,
             CASE WHEN $6 = 'confirmed' THEN COALESCE($5::date, CURRENT_DATE) END)
     RETURNING id`,
    [customerId, warehouse.id, notes, user.id, opts.date ?? null, opts.status ?? 'draft'],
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
  const order = await lockOrder(tx, id, 'confirmed', 'shipped');
  const { warehouseId, code: warehouseCode } = await tx.one(
    'SELECT w.id AS warehouse_id, w.code FROM sales_orders so JOIN warehouses w ON w.id = so.warehouse_id WHERE so.id = $1',
    [order.id],
  );

  const need = await tx.query(
    'SELECT product_id, sum(qty)::int AS qty FROM sales_order_items WHERE sales_order_id = $1 GROUP BY product_id ORDER BY product_id',
    [id],
  );
  // Lock the affected product rows in id order. Locking in a consistent order
  // means two concurrent shipments can't deadlock waiting on each other.
  await lockProducts(tx, need.map((n) => n.productId));

  // Check every line first so the error lists ALL shortages, not just the first.
  const shortages = await tx.query(
    `SELECT p.sku, p.name, COALESCE(sl.qty_on_hand, 0) AS on_hand, n.qty AS required
       FROM unnest($1::int[], $2::int[]) AS n(product_id, qty)
       JOIN products p ON p.id = n.product_id
       LEFT JOIN stock_levels sl ON sl.product_id = n.product_id AND sl.warehouse_id = $3
      WHERE COALESCE(sl.qty_on_hand, 0) < n.qty`,
    [need.map((n) => n.productId), need.map((n) => n.qty), warehouseId],
  );
  if (shortages.length) {
    throw conflict(`Cannot ship SO-${id} from ${warehouseCode}: insufficient stock.`, shortages);
  }

  const { d: shippedOn } = await tx.one('SELECT COALESCE($1::date, CURRENT_DATE) AS d', [opts.date ?? null]);
  for (const line of need) {
    await issueStock(tx, {
      productId: line.productId, warehouseId, qty: line.qty,
      reason: 'sales_shipment', refType: 'sales_order', refId: id, date: shippedOn, user,
    });
  }
  await tx.query(`UPDATE sales_orders SET status = 'shipped', shipped_on = $2 WHERE id = $1`, [id, shippedOn]);

  // COGS = the value that actually left inventory, summed in SQL.
  const { cogs } = await tx.one(
    `SELECT COALESCE(-sum(value_change), 0)::numeric(14,2) AS cogs
       FROM stock_movements WHERE ref_type = 'sales_order' AND ref_id = $1 AND reason = 'sales_shipment'`,
    [id],
  );
  if (cogs > 0) {
    await postJournalEntry(tx, {
      date: shippedOn,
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
