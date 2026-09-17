import { conflict, notFound, unprocessable } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';
import { assertProductsExist } from './salesOrders.js';

// Purchase order lifecycle:  draft → sent → received
//   receive → adds stock at the PO's unit cost, posts (Dr Inventory / Cr Accounts Payable)

const PO_SELECT = `
  SELECT po.id, po.supplier_id, s.name AS supplier_name, po.status, po.order_date AS date,
         po.notes, po.created_by, po.sent_on, po.received_on, po.created_at,
         t.item_count, t.total, b.amount_paid, b.balance
    FROM purchase_orders po
    JOIN suppliers s ON s.id = po.supplier_id
    JOIN purchase_order_totals t ON t.purchase_order_id = po.id
    JOIN purchase_order_balances b ON b.purchase_order_id = po.id`;

export function listPurchaseOrders(db, { supplierId, status } = {}) {
  return db.query(
    `${PO_SELECT}
      WHERE ($1::int IS NULL OR po.supplier_id = $1) AND ($2::text IS NULL OR po.status = $2)
      ORDER BY po.id DESC`,
    [supplierId ?? null, status ?? null],
  );
}

export async function getPurchaseOrder(db, id) {
  const po = await db.one(`${PO_SELECT} WHERE po.id = $1`, [id]);
  if (!po) throw notFound('Purchase order');
  po.items = await db.query(
    `SELECT i.id, i.product_id, p.name AS product_name, p.sku, i.qty, i.unit_cost, i.line_total
       FROM purchase_order_items i JOIN products p ON p.id = i.product_id
      WHERE i.purchase_order_id = $1 ORDER BY i.id`,
    [id],
  );
  po.payments = await db.query(
    'SELECT id, payment_date, amount, method, reference FROM payments WHERE purchase_order_id = $1 ORDER BY payment_date, id',
    [id],
  );
  return po;
}

async function lockPurchaseOrder(tx, id, expectedStatus, action) {
  const po = await tx.one('SELECT id, status, supplier_id FROM purchase_orders WHERE id = $1 FOR UPDATE', [id]);
  if (!po) throw notFound('Purchase order');
  if (po.status !== expectedStatus) {
    throw conflict(`PO-${id} is ${po.status}; only ${expectedStatus} purchase orders can be ${action}.`);
  }
  return po;
}

export async function createPurchaseOrder(tx, { supplierId, notes = '', items }, user, opts = {}) {
  const supplier = await tx.one('SELECT status FROM suppliers WHERE id = $1', [supplierId]);
  if (!supplier) throw unprocessable('Supplier does not exist.');
  if (supplier.status !== 'active') throw unprocessable('Cannot create a purchase order for an inactive supplier.');
  await assertProductsExist(tx, items.map((i) => i.productId));

  const po = await tx.one(
    `INSERT INTO purchase_orders (supplier_id, notes, created_by, order_date)
     VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE)) RETURNING id`,
    [supplierId, notes, user.id, opts.date ?? null],
  );
  await tx.query(
    `INSERT INTO purchase_order_items (purchase_order_id, product_id, qty, unit_cost)
     SELECT $1, * FROM unnest($2::int[], $3::int[], $4::numeric[])`,
    [po.id, items.map((i) => i.productId), items.map((i) => i.qty), items.map((i) => i.unitCost)],
  );
  return po;
}

export async function sendPurchaseOrder(tx, id, user, opts = {}) {
  await lockPurchaseOrder(tx, id, 'draft', 'sent');
  await tx.query(
    `UPDATE purchase_orders SET status = 'sent', sent_on = COALESCE($2::date, CURRENT_DATE) WHERE id = $1`,
    [id, opts.date ?? null],
  );
}

export async function receivePurchaseOrder(tx, id, user, opts = {}) {
  const po = await lockPurchaseOrder(tx, id, 'sent', 'received');
  const { d: receivedOn } = await tx.one('SELECT COALESCE($1::date, CURRENT_DATE) AS d', [opts.date ?? null]);

  // Lock products in id order (deadlock avoidance, same as shipping).
  await tx.query(
    `SELECT p.id FROM products p
      WHERE p.id IN (SELECT product_id FROM purchase_order_items WHERE purchase_order_id = $1)
      ORDER BY p.id FOR UPDATE`,
    [id],
  );
  await tx.query(
    `UPDATE products p SET qty_on_hand = p.qty_on_hand + got.qty
       FROM (SELECT product_id, sum(qty) AS qty FROM purchase_order_items WHERE purchase_order_id = $1 GROUP BY product_id) got
      WHERE p.id = got.product_id`,
    [id],
  );
  await tx.query(
    `INSERT INTO stock_movements (product_id, qty_change, reason, unit_cost, ref_type, ref_id, moved_on, created_by)
     SELECT product_id, qty, 'purchase_receipt', unit_cost, 'purchase_order', $1, $2, $3
       FROM purchase_order_items WHERE purchase_order_id = $1`,
    [id, receivedOn, user.id],
  );
  await tx.query(`UPDATE purchase_orders SET status = 'received', received_on = $2 WHERE id = $1`, [id, receivedOn]);

  const { total } = await tx.one('SELECT total FROM purchase_order_totals WHERE purchase_order_id = $1', [id]);
  const supplier = await tx.one('SELECT name FROM suppliers WHERE id = $1', [po.supplierId]);
  if (total > 0) {
    await postJournalEntry(tx, {
      date: receivedOn,
      memo: `Goods received — PO-${id} (${supplier.name})`,
      sourceType: 'purchase_receipt',
      sourceId: id,
      createdBy: user.id,
      lines: [
        { account: ACCOUNTS.INVENTORY, debit: total },
        { account: ACCOUNTS.ACCOUNTS_PAYABLE, credit: total },
      ],
    });
  }
}

export async function deletePurchaseOrder(tx, id) {
  await lockPurchaseOrder(tx, id, 'draft', 'deleted');
  await tx.query('DELETE FROM purchase_orders WHERE id = $1', [id]);
}
