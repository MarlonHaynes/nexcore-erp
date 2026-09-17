import { conflict, notFound } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';
import { getWarehouse, receiveStock } from './inventory.js';

// Product master data. Stock quantities are NOT edited here any more: with
// several warehouses and weighted-average cost, stock only changes through
// receipts, shipments, adjustments and transfers (services/inventory.js).

export const PRODUCT_SELECT = `
  SELECT p.id, p.sku, p.name, p.category, p.description, p.barcode, p.price,
         p.cost AS last_cost, ps.avg_cost, ps.qty_on_hand AS stock, p.inventory_value,
         p.min_stock, p.reorder_qty, p.supplier_id, s.name AS supplier_name, p.created_at,
         COALESCE((
           SELECT json_agg(json_build_object('warehouseId', w.id, 'code', w.code, 'qty', sl.qty_on_hand) ORDER BY w.code)
             FROM stock_levels sl JOIN warehouses w ON w.id = sl.warehouse_id
            WHERE sl.product_id = p.id AND sl.qty_on_hand > 0
         ), '[]') AS stock_by_warehouse
    FROM products p
    JOIN product_stock ps ON ps.product_id = p.id
    LEFT JOIN suppliers s ON s.id = p.supplier_id`;

export async function createProduct(tx, data, user, opts = {}) {
  const product = await tx.one(
    `INSERT INTO products (sku, name, category, description, barcode, price, cost, min_stock, reorder_qty, supplier_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [data.sku, data.name, data.category, data.description, data.barcode, data.price, data.cost,
      data.minStock, data.reorderQty, data.supplierId],
  );

  if (data.openingStock > 0) {
    // Starting stock is valued at the entered unit cost and treated as
    // contributed opening inventory (Dr Inventory / Cr Owner's Capital).
    const wh = await getWarehouse(tx, data.warehouseId);
    const { value } = await tx.one('SELECT round($1::numeric * $2, 2) AS value', [data.cost, data.openingStock]);
    const movement = await receiveStock(tx, {
      productId: product.id, warehouseId: wh.id, qty: data.openingStock, value,
      reason: 'opening', refType: 'manual', date: opts.date, user,
    });
    if (value > 0) {
      await postJournalEntry(tx, {
        date: movement.movedOn,
        memo: `Opening stock — ${data.sku} (${data.openingStock} @ ${wh.code})`,
        sourceType: 'opening_balance',
        sourceId: movement.id,
        createdBy: user.id,
        lines: [
          { account: ACCOUNTS.INVENTORY, debit: value },
          { account: ACCOUNTS.OWNERS_CAPITAL, credit: value },
        ],
      });
    }
  }
  return product;
}

export async function updateProduct(tx, id, data) {
  const row = await tx.one(
    `UPDATE products SET sku = $2, name = $3, category = $4, description = $5, barcode = $6,
            price = $7, cost = $8, min_stock = $9, reorder_qty = $10, supplier_id = $11
      WHERE id = $1 RETURNING id`,
    [id, data.sku, data.name, data.category, data.description, data.barcode, data.price, data.cost,
      data.minStock, data.reorderQty, data.supplierId],
  );
  if (!row) throw notFound('Product');
}

export async function deleteProduct(tx, id) {
  const p = await tx.one(
    `SELECT ps.qty_on_hand,
            EXISTS (SELECT 1 FROM sales_order_items WHERE product_id = $1)
         OR EXISTS (SELECT 1 FROM purchase_order_items WHERE product_id = $1)
         OR EXISTS (SELECT 1 FROM quote_items WHERE product_id = $1) AS used
       FROM products p JOIN product_stock ps ON ps.product_id = p.id
      WHERE p.id = $1 FOR UPDATE OF p`,
    [id],
  );
  if (!p) throw notFound('Product');
  if (p.used) throw conflict('This product appears on quotes or orders, so it is kept for history and cannot be deleted.');
  if (p.qtyOnHand > 0) throw conflict('Adjust stock to 0 in every warehouse before deleting, so its value is written off in the ledger.');
  await tx.query('DELETE FROM products WHERE id = $1', [id]);
}
