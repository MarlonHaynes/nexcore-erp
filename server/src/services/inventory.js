import { conflict, notFound, unprocessable } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';

// Every change to stock quantity or inventory value goes through this module.
// See migrations/005_inventory_depth.sql for the costing model. In short:
//   receive → value += actual cost
//   issue   → value -= average cost × qty (the exact remaining value when the
//             last unit leaves), so the GL Inventory account and
//             SUM(products.inventory_value) are always identical.
//
// Callers must hold a lock on the product row (lockProducts) inside a
// transaction. All quantity/value math is done in SQL (NUMERIC).

/**
 * Locks product rows in ascending id order. Every stock-changing operation
 * locks products this way, so concurrent operations on overlapping products
 * queue behind each other instead of deadlocking.
 */
export async function lockProducts(tx, productIds) {
  const ids = [...new Set(productIds)].sort((a, b) => a - b);
  const rows = await tx.query('SELECT id, sku, name FROM products WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [ids]);
  if (rows.length !== ids.length) throw unprocessable('One or more products do not exist.');
  return rows;
}

export async function getWarehouse(tx, warehouseId, { requireActive = true } = {}) {
  const wh = warehouseId
    ? await tx.one('SELECT id, code, name, active FROM warehouses WHERE id = $1', [warehouseId])
    : await tx.one('SELECT id, code, name, active FROM warehouses WHERE is_default');
  if (!wh) throw unprocessable('Warehouse does not exist.');
  if (requireActive && !wh.active) throw unprocessable(`Warehouse ${wh.code} is inactive.`);
  return wh;
}

/** Adds units at a known total cost. Returns the movement. */
export async function receiveStock(tx, { productId, warehouseId, qty, value, reason, refType = null, refId = null, date = null, user }) {
  await tx.query(
    `INSERT INTO stock_levels (product_id, warehouse_id, qty_on_hand) VALUES ($1, $2, $3)
     ON CONFLICT (product_id, warehouse_id) DO UPDATE SET qty_on_hand = stock_levels.qty_on_hand + EXCLUDED.qty_on_hand`,
    [productId, warehouseId, qty],
  );
  await tx.query('UPDATE products SET inventory_value = inventory_value + $2 WHERE id = $1', [productId, value]);
  return tx.one(
    `INSERT INTO stock_movements (product_id, warehouse_id, qty_change, reason, unit_cost, value_change, ref_type, ref_id, moved_on, created_by)
     VALUES ($1, $2, $3::int, $4, round($5::numeric / $3::int, 4), $5::numeric, $6, $7, COALESCE($8::date, CURRENT_DATE), $9)
     RETURNING id, moved_on, value_change`,
    [productId, warehouseId, qty, reason, value, refType, refId, date, user.id],
  );
}

/**
 * Removes units at weighted-average cost. Returns the movement, whose
 * value_change is the (negative) cost removed.
 */
export async function issueStock(tx, { productId, warehouseId, qty, reason, refType = null, refId = null, date = null, user }) {
  const pos = await tx.one(
    `SELECT COALESCE((SELECT qty_on_hand FROM stock_levels WHERE product_id = $1 AND warehouse_id = $2), 0) AS here,
            COALESCE((SELECT sum(qty_on_hand) FROM stock_levels WHERE product_id = $1), 0)::int AS total,
            p.inventory_value, p.sku
       FROM products p WHERE p.id = $1`,
    [productId, warehouseId],
  );
  if (pos.here < qty) {
    throw conflict(`Insufficient stock of ${pos.sku}: ${pos.here} on hand in this warehouse, ${qty} required.`);
  }

  // Taking every remaining unit takes all remaining value (no rounding residue).
  const { valueOut } = await tx.one(
    `SELECT CASE WHEN $1::int = $2::int THEN $3::numeric
                 ELSE round($3::numeric * $1 / $2, 2) END AS value_out`,
    [qty, pos.total, pos.inventoryValue],
  );

  await tx.query('UPDATE stock_levels SET qty_on_hand = qty_on_hand - $3 WHERE product_id = $1 AND warehouse_id = $2', [productId, warehouseId, qty]);
  await tx.query('UPDATE products SET inventory_value = inventory_value - $2 WHERE id = $1', [productId, valueOut]);
  return tx.one(
    `INSERT INTO stock_movements (product_id, warehouse_id, qty_change, reason, unit_cost, value_change, ref_type, ref_id, moved_on, created_by)
     VALUES ($1, $2, -$3::int, $4, round($5::numeric / $3::int, 4), -$5::numeric, $6, $7, COALESCE($8::date, CURRENT_DATE), $9)
     RETURNING id, moved_on, value_change`,
    [productId, warehouseId, qty, reason, valueOut, refType, refId, date, user.id],
  );
}

/**
 * Manual stock correction in one warehouse (cycle count, damage, found stock).
 * Posts the value change against 5100 Inventory Adjustments.
 */
export async function adjustStock(tx, productId, { warehouseId, qtyChange, note = '' }, user, opts = {}) {
  const [product] = await lockProducts(tx, [productId]);
  const wh = await getWarehouse(tx, warehouseId);

  let movement;
  if (qtyChange > 0) {
    // Found stock is valued at the current average (or last cost when none on hand).
    const { value } = await tx.one(
      'SELECT round(avg_cost * $2, 2) AS value FROM product_stock WHERE product_id = $1',
      [productId, qtyChange],
    );
    movement = await receiveStock(tx, { productId, warehouseId: wh.id, qty: qtyChange, value, reason: 'adjustment', refType: 'manual', date: opts.date, user });
  } else {
    movement = await issueStock(tx, { productId, warehouseId: wh.id, qty: -qtyChange, reason: 'adjustment', refType: 'manual', date: opts.date, user });
  }

  const amount = Math.abs(movement.valueChange);
  if (amount > 0) {
    const increase = qtyChange > 0;
    await postJournalEntry(tx, {
      date: movement.movedOn,
      memo: `Stock adjustment ${increase ? '+' : ''}${qtyChange} ${product.sku} @ ${wh.code}${note ? ` — ${note}` : ''}`,
      sourceType: 'inventory_adjustment',
      sourceId: movement.id,
      createdBy: user.id,
      lines: [
        { account: ACCOUNTS.INVENTORY, debit: increase ? amount : 0, credit: increase ? 0 : amount },
        { account: ACCOUNTS.INVENTORY_ADJUSTMENTS, debit: increase ? 0 : amount, credit: increase ? amount : 0 },
      ],
    });
  }
  return movement;
}

/**
 * Moves units between warehouses. Company-wide average cost means the value
 * doesn't change, so nothing is posted to the ledger — the movements are
 * recorded with value_change 0 for the audit trail.
 */
export async function transferStock(tx, { productId, fromWarehouseId, toWarehouseId, qty, note = '' }, user, opts = {}) {
  if (fromWarehouseId === toWarehouseId) throw unprocessable('Choose two different warehouses.');
  const [product] = await lockProducts(tx, [productId]);
  const from = await getWarehouse(tx, fromWarehouseId, { requireActive: false });
  const to = await getWarehouse(tx, toWarehouseId);

  const { here } = await tx.one(
    'SELECT COALESCE((SELECT qty_on_hand FROM stock_levels WHERE product_id = $1 AND warehouse_id = $2), 0) AS here',
    [productId, from.id],
  );
  if (here < qty) throw conflict(`Only ${here} of ${product.sku} on hand in ${from.code}.`);

  const transfer = await tx.one(
    `INSERT INTO stock_transfers (product_id, from_warehouse_id, to_warehouse_id, qty, note, transferred_on, created_by)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE), $7) RETURNING id, transferred_on`,
    [productId, from.id, to.id, qty, note, opts.date ?? null, user.id],
  );
  await tx.query('UPDATE stock_levels SET qty_on_hand = qty_on_hand - $3 WHERE product_id = $1 AND warehouse_id = $2', [productId, from.id, qty]);
  await tx.query(
    `INSERT INTO stock_levels (product_id, warehouse_id, qty_on_hand) VALUES ($1, $2, $3)
     ON CONFLICT (product_id, warehouse_id) DO UPDATE SET qty_on_hand = stock_levels.qty_on_hand + EXCLUDED.qty_on_hand`,
    [productId, to.id, qty],
  );
  await tx.query(
    `INSERT INTO stock_movements (product_id, warehouse_id, qty_change, reason, unit_cost, value_change, ref_type, ref_id, moved_on, created_by)
     SELECT $1, w.id, CASE WHEN w.id = $2 THEN -$4::int ELSE $4::int END,
            CASE WHEN w.id = $2 THEN 'transfer_out' ELSE 'transfer_in' END,
            ps.avg_cost, 0, 'stock_transfer', $5, $6, $7
       FROM warehouses w CROSS JOIN product_stock ps
      WHERE w.id IN ($2, $3) AND ps.product_id = $1`,
    [productId, from.id, to.id, qty, transfer.id, transfer.transferredOn, user.id],
  );
  return transfer;
}

/** Movement history for one product, newest first, with running totals. */
export function productMovements(db, productId) {
  return db.query(
    `SELECT m.id, m.moved_on, m.reason, m.qty_change, m.unit_cost, m.value_change,
            m.ref_type, m.ref_id, w.code AS warehouse_code, u.name AS created_by_name,
            sum(m.qty_change)   OVER running AS balance_qty,
            sum(m.value_change) OVER running AS balance_value
       FROM stock_movements m
       JOIN warehouses w ON w.id = m.warehouse_id
       LEFT JOIN users u ON u.id = m.created_by
      WHERE m.product_id = $1
     WINDOW running AS (ORDER BY m.moved_on, m.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
      ORDER BY m.moved_on DESC, m.id DESC`,
    [productId],
  );
}

/** Recent movements across all products (optionally one warehouse). */
export function recentMovements(db, { warehouseId, limit = 200 } = {}) {
  return db.query(
    `SELECT m.id, m.moved_on, m.reason, m.qty_change, m.unit_cost, m.value_change, m.ref_type, m.ref_id,
            p.id AS product_id, p.sku, p.name AS product_name, w.code AS warehouse_code, u.name AS created_by_name
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       JOIN warehouses w ON w.id = m.warehouse_id
       LEFT JOIN users u ON u.id = m.created_by
      WHERE ($1::int IS NULL OR m.warehouse_id = $1)
      ORDER BY m.moved_on DESC, m.id DESC
      LIMIT $2`,
    [warehouseId ?? null, limit],
  );
}

/**
 * Products whose projected stock (on hand − committed + on order) is at or
 * below the reorder point. Suggested quantity brings projected stock up to
 * reorder point + reorder quantity.
 */
export function reorderAlerts(db) {
  return db.query(
    `SELECT p.id AS product_id, p.sku, p.name, p.min_stock AS reorder_point, p.reorder_qty, p.cost AS last_cost,
            p.supplier_id, s.name AS supplier_name,
            ip.qty_on_hand, ip.committed, ip.on_order, ip.projected,
            GREATEST(p.min_stock + p.reorder_qty - ip.projected, 1) AS suggested_qty
       FROM inventory_position ip
       JOIN products p ON p.id = ip.product_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
      WHERE ip.projected <= p.min_stock
      ORDER BY (ip.projected - p.min_stock), p.name`,
  );
}
