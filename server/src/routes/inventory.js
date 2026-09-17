import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { notFound } from '../lib/httpError.js';
import { parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import {
  adjustStock, productMovements, recentMovements, reorderAlerts, transferStock,
} from '../services/inventory.js';
import { createReorderPurchaseOrders } from '../services/purchaseOrders.js';

const router = Router();
const positiveId = z.coerce.number().int().positive();

// ── Warehouses ───────────────────────────────────────────────────────────────
const warehouseSchema = z.object({
  code: text(10).transform((s) => s.toUpperCase()).pipe(z.string().regex(/^[A-Z0-9]{2,10}$/, 'Use 2–10 letters or digits.')),
  name: text(100).min(1, 'Name is required.'),
  address: text(300).default(''),
  active: z.boolean().default(true),
});

router.get('/warehouses', async (req, res) => {
  res.json(await db.query(
    `SELECT w.id, w.code, w.name, w.address, w.is_default, w.active,
            COALESCE(sum(sl.qty_on_hand), 0)::int AS units,
            count(sl.product_id) FILTER (WHERE sl.qty_on_hand > 0)::int AS products
       FROM warehouses w LEFT JOIN stock_levels sl ON sl.warehouse_id = w.id
      GROUP BY w.id ORDER BY w.is_default DESC, w.code`,
  ));
});

router.post('/warehouses', requireRole('admin'), async (req, res) => {
  const w = warehouseSchema.parse(req.body);
  res.status(201).json(await db.one(
    'INSERT INTO warehouses (code, name, address, active) VALUES ($1, $2, $3, $4) RETURNING *',
    [w.code, w.name, w.address, w.active],
  ));
});

router.put('/warehouses/:id', requireRole('admin'), async (req, res) => {
  const w = warehouseSchema.parse(req.body);
  // The CHECK constraint rejects deactivating the default warehouse.
  const row = await db.one(
    'UPDATE warehouses SET code = $2, name = $3, address = $4, active = $5 WHERE id = $1 RETURNING *',
    [parseId(req.params.id), w.code, w.name, w.address, w.active],
  );
  if (!row) throw notFound('Warehouse');
  res.json(row);
});

// ── Stock operations ─────────────────────────────────────────────────────────
const adjustmentSchema = z.object({
  warehouseId: positiveId,
  qtyChange: z.coerce.number().int().refine((n) => n !== 0, 'Enter a non-zero quantity.').refine((n) => Math.abs(n) <= 1_000_000),
  note: text(300).min(1, 'Give a reason for the adjustment.'),
});

// Adjustments change the balance sheet (they post to the ledger): admin only.
router.post('/products/:id/adjustments', requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  const data = adjustmentSchema.parse(req.body);
  const movement = await withTransaction((tx) => adjustStock(tx, id, data, req.user));
  res.status(201).json(movement);
});

const transferSchema = z.object({
  productId: positiveId,
  fromWarehouseId: positiveId,
  toWarehouseId: positiveId,
  qty: z.coerce.number().int().positive().max(1_000_000),
  note: text(300).default(''),
});

// Transfers don't change inventory value, so staff can do them.
router.post('/stock-transfers', async (req, res) => {
  const data = transferSchema.parse(req.body);
  const transfer = await withTransaction((tx) => transferStock(tx, data, req.user));
  res.status(201).json(transfer);
});

router.get('/products/:id/movements', async (req, res) => {
  res.json(await productMovements(db, parseId(req.params.id)));
});

router.get('/stock-movements', async (req, res) => {
  const q = z.object({
    warehouseId: positiveId.optional(),
    limit: z.coerce.number().int().min(1).max(1000).default(200),
  }).parse(req.query);
  res.json(await recentMovements(db, q));
});

// ── Reordering ───────────────────────────────────────────────────────────────
router.get('/reorder-alerts', async (req, res) => {
  res.json(await reorderAlerts(db));
});

router.post('/reorder-alerts/purchase-orders', async (req, res) => {
  const data = z.object({
    productIds: z.array(positiveId).min(1, 'Select at least one product.').max(500),
    warehouseId: positiveId.optional(),
  }).parse(req.body);
  res.status(201).json(await withTransaction((tx) => createReorderPurchaseOrders(tx, data, req.user)));
});

export default router;
