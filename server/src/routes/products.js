import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { forbidden, notFound } from '../lib/httpError.js';
import { money, parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { PRODUCT_SELECT, createProduct, deleteProduct, updateProduct } from '../services/products.js';

const router = Router();

const productSchema = z.object({
  name: text(200).min(1, 'Product name is required.'),
  sku: text(50).min(1, 'SKU is required.').transform((s) => s.toUpperCase()),
  category: text(100).min(1, 'Category is required.'),
  description: text(2000).default(''),
  barcode: text(50).default(''),
  price: money,
  cost: money, // last purchase cost (also the unit cost of any opening stock)
  minStock: z.coerce.number().int().min(0).max(10_000_000),
  reorderQty: z.coerce.number().int().min(0).max(10_000_000).default(0),
  supplierId: z.coerce.number().int().positive().nullable().default(null),
});

// Stock is never set by editing a product; only new products may start with stock.
const createSchema = productSchema.extend({
  openingStock: z.coerce.number().int().min(0).max(10_000_000).default(0),
  warehouseId: z.coerce.number().int().positive().optional(),
});

router.get('/', async (req, res) => {
  res.json(await db.query(`${PRODUCT_SELECT} ORDER BY p.name`));
});

router.get('/:id', async (req, res) => {
  const product = await db.one(`${PRODUCT_SELECT} WHERE p.id = $1`, [parseId(req.params.id)]);
  if (!product) throw notFound('Product');
  res.json(product);
});

router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  if (data.openingStock > 0 && req.user.role !== 'admin') throw forbidden('Only admins can set opening stock.');
  const { id } = await withTransaction((tx) => createProduct(tx, data, req.user));
  res.status(201).json(await db.one(`${PRODUCT_SELECT} WHERE p.id = $1`, [id]));
});

router.put('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const data = productSchema.parse(req.body);
  await withTransaction((tx) => updateProduct(tx, id, data));
  res.json(await db.one(`${PRODUCT_SELECT} WHERE p.id = $1`, [id]));
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  await withTransaction((tx) => deleteProduct(tx, parseId(req.params.id)));
  res.status(204).end();
});

export default router;
