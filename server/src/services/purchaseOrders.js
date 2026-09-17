import { conflict, notFound, unprocessable } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';
import { assertProductsExist } from './salesOrders.js';
import { getWarehouse, lockProducts, receiveStock } from './inventory.js';

// Purchase order lifecycle:  draft → sent → received
//   receive → adds stock to the PO's warehouse at the PO's actual cost (which
//             moves the weighted average), posts (Dr Inventory / Cr Accounts Payable)

const PO_SELECT = `
  SELECT po.id, po.supplier_id, s.name AS supplier_name, po.status, po.order_date AS date,
         po.notes, po.created_by, po.sent_on, po.received_on, po.created_at,
         po.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
         t.item_count, t.total, b.amount_paid, b.balance
    FROM purchase_orders po
    JOIN suppliers s ON s.id = po.supplier_id
    JOIN warehouses w ON w.id = po.warehouse_id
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
  const po = await tx.one('SELECT id, status, supplier_id, warehouse_id FROM purchase_orders WHERE id = $1 FOR UPDATE', [id]);
  if (!po) throw notFound('Purchase order');
  if (po.status !== expectedStatus) {
    throw conflict(`PO-${id} is ${po.status}; only ${expectedStatus} purchase orders can be ${action}.`);
  }
  return po;
}

export async function createPurchaseOrder(tx, { supplierId, warehouseId, notes = '', items }, user, opts = {}) {
  const supplier = await tx.one('SELECT status FROM suppliers WHERE id = $1', [supplierId]);
  if (!supplier) throw unprocessable('Supplier does not exist.');
  if (supplier.status !== 'active') throw unprocessable('Cannot create a purchase order for an inactive supplier.');
  await assertProductsExist(tx, items.map((i) => i.productId));
  const warehouse = await getWarehouse(tx, warehouseId);

  const po = await tx.one(
    `INSERT INTO purchase_orders (supplier_id, warehouse_id, notes, created_by, order_date)
     VALUES ($1, $2, $3, $4, COALESCE($5::date, CURRENT_DATE)) RETURNING id`,
    [supplierId, warehouse.id, notes, user.id, opts.date ?? null],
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

  // One receipt per product (a PO may list the same product twice at different costs).
  const lines = await tx.query(
    `SELECT product_id, sum(qty)::int AS qty, sum(line_total)::numeric(14,2) AS value
       FROM purchase_order_items WHERE purchase_order_id = $1
      GROUP BY product_id ORDER BY product_id`,
    [id],
  );
  await lockProducts(tx, lines.map((l) => l.productId));

  for (const line of lines) {
    await receiveStock(tx, {
      productId: line.productId, warehouseId: po.warehouseId, qty: line.qty, value: line.value,
      reason: 'purchase_receipt', refType: 'purchase_order', refId: id, date: receivedOn, user,
    });
    // Remember the latest price paid: it pre-fills future POs and values stock
    // adjustments when nothing is on hand.
    await tx.query('UPDATE products SET cost = round($2::numeric / $3, 2) WHERE id = $1', [line.productId, line.value, line.qty]);
  }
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

/**
 * Turns selected reorder alerts into draft purchase orders: one PO per
 * preferred supplier, suggested quantities at the last purchase cost.
 * Products without a preferred supplier are returned as `skipped`.
 */
export async function createReorderPurchaseOrders(tx, { productIds, warehouseId }, user) {
  const alerts = await tx.query(
    `SELECT p.id AS product_id, p.sku, p.supplier_id, s.status AS supplier_status, p.cost,
            GREATEST(p.min_stock + p.reorder_qty - ip.projected, 1) AS qty
       FROM inventory_position ip
       JOIN products p ON p.id = ip.product_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
      WHERE p.id = ANY($1::int[]) AND ip.projected <= p.min_stock
      ORDER BY p.supplier_id, p.id`,
    [productIds],
  );

  const bySupplier = new Map();
  const skipped = [];
  for (const a of alerts) {
    if (!a.supplierId || a.supplierStatus !== 'active') { skipped.push(a.sku); continue; }
    if (!bySupplier.has(a.supplierId)) bySupplier.set(a.supplierId, []);
    bySupplier.get(a.supplierId).push({ productId: a.productId, qty: a.qty, unitCost: a.cost });
  }

  const created = [];
  for (const [supplierId, items] of bySupplier) {
    const po = await createPurchaseOrder(tx, { supplierId, warehouseId, notes: 'Created from reorder alerts', items }, user);
    created.push(po.id);
  }
  return { created, skipped };
}
