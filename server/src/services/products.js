import { conflict, forbidden, notFound } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';

// Products carry inventory VALUE, so stock changes made by hand must also hit
// the ledger — otherwise the Inventory account would drift away from the
// actual stock on hand.

export const PRODUCT_SELECT = `
  SELECT p.id, p.sku, p.name, p.category, p.description, p.barcode, p.price, p.cost,
         p.qty_on_hand AS stock, p.min_stock, p.supplier_id, s.name AS supplier_name, p.created_at
    FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id`;

async function recordStockChange(tx, { productId, delta, reason, date, user, memo }) {
  const movement = await tx.one(
    `INSERT INTO stock_movements (product_id, qty_change, reason, unit_cost, ref_type, moved_on, created_by)
     SELECT id, $2, $3, cost, 'manual', COALESCE($4::date, CURRENT_DATE), $5 FROM products WHERE id = $1
     RETURNING id, moved_on, round(abs(qty_change) * unit_cost, 2) AS value`,
    [productId, delta, reason, date ?? null, user.id],
  );
  if (movement.value === 0) return; // zero-cost item: nothing to post

  // New products' starting stock is opening inventory (contributed capital);
  // later corrections (count differences, damage) are an adjustment expense.
  const offset = reason === 'opening' ? ACCOUNTS.OWNERS_CAPITAL : ACCOUNTS.INVENTORY_ADJUSTMENTS;
  const increase = delta > 0;
  await postJournalEntry(tx, {
    date: movement.movedOn,
    memo,
    sourceType: reason === 'opening' ? 'opening_balance' : 'inventory_adjustment',
    sourceId: movement.id,
    createdBy: user.id,
    lines: [
      { account: ACCOUNTS.INVENTORY, debit: increase ? movement.value : 0, credit: increase ? 0 : movement.value },
      { account: offset, debit: increase ? 0 : movement.value, credit: increase ? movement.value : 0 },
    ],
  });
}

export async function createProduct(tx, data, user, opts = {}) {
  const product = await tx.one(
    `INSERT INTO products (sku, name, category, description, barcode, price, cost, min_stock, supplier_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [data.sku, data.name, data.category, data.description, data.barcode, data.price, data.cost, data.minStock, data.supplierId],
  );
  if (data.stock > 0) {
    if (user.role !== 'admin') throw forbidden('Only admins can set opening stock.');
    await tx.query('UPDATE products SET qty_on_hand = $2 WHERE id = $1', [product.id, data.stock]);
    await recordStockChange(tx, {
      productId: product.id, delta: data.stock, reason: 'opening', date: opts.date, user,
      memo: `Opening stock — ${data.sku}`,
    });
  }
  return product;
}

export async function updateProduct(tx, id, data, user) {
  const current = await tx.one('SELECT qty_on_hand, sku FROM products WHERE id = $1 FOR UPDATE', [id]);
  if (!current) throw notFound('Product');

  await tx.query(
    `UPDATE products SET sku = $2, name = $3, category = $4, description = $5, barcode = $6,
            price = $7, cost = $8, min_stock = $9, supplier_id = $10
      WHERE id = $1`,
    [id, data.sku, data.name, data.category, data.description, data.barcode, data.price, data.cost, data.minStock, data.supplierId],
  );

  const delta = data.stock - current.qtyOnHand;
  if (delta !== 0) {
    // Changing stock by hand changes the balance sheet: admin only.
    if (user.role !== 'admin') throw forbidden('Only admins can adjust stock quantities.');
    await tx.query('UPDATE products SET qty_on_hand = $2 WHERE id = $1', [id, data.stock]);
    await recordStockChange(tx, {
      productId: id, delta, reason: 'adjustment', user,
      memo: `Stock adjustment ${delta > 0 ? '+' : ''}${delta} — ${data.sku}`,
    });
  }
}

export async function deleteProduct(tx, id) {
  const p = await tx.one(
    `SELECT qty_on_hand,
            EXISTS (SELECT 1 FROM sales_order_items WHERE product_id = $1)
         OR EXISTS (SELECT 1 FROM purchase_order_items WHERE product_id = $1) AS used
       FROM products WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!p) throw notFound('Product');
  if (p.used) throw conflict('This product appears on sales or purchase orders, so it is kept for history and cannot be deleted.');
  if (p.qtyOnHand > 0) throw conflict('Adjust stock to 0 before deleting, so the inventory value is written off in the ledger.');
  await tx.query('DELETE FROM products WHERE id = $1', [id]);
}
