import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { money, parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { streamPackingSlipPdf } from '../pdf/packingSlipPdf.js';
import {
  confirmSalesOrder, createSalesOrder, deleteSalesOrder, getSalesOrder,
  invoiceSalesOrder, listSalesOrders, shipSalesOrder,
} from '../services/salesOrders.js';

const router = Router();

const createSchema = z.object({
  customerId: z.coerce.number().int().positive({ message: 'Select a customer.' }),
  warehouseId: z.coerce.number().int().positive().optional(), // ship-from; defaults to the default warehouse
  notes: text(2000).default(''),
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    qty: z.coerce.number().int().positive().max(100_000),
    unitPrice: money,
  })).min(1, 'Add at least one line item.').max(200),
});

router.get('/', async (req, res) => {
  res.json(await listSalesOrders(db));
});

router.get('/:id', async (req, res) => {
  res.json(await getSalesOrder(db, parseId(req.params.id)));
});

router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  const { id } = await withTransaction((tx) => createSalesOrder(tx, data, req.user));
  res.status(201).json(await getSalesOrder(db, id));
});

// Explicit state-transition endpoints (see services/salesOrders.js).
const transition = (fn) => async (req, res) => {
  const id = parseId(req.params.id);
  await withTransaction((tx) => fn(tx, id, req.user));
  res.json(await getSalesOrder(db, id));
};
router.post('/:id/confirm', transition(confirmSalesOrder));
router.post('/:id/ship', transition(shipSalesOrder));
router.post('/:id/invoice', transition(invoiceSalesOrder));

router.get('/:id/packing-slip.pdf', async (req, res) => {
  await streamPackingSlipPdf(res, parseId(req.params.id));
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  await withTransaction((tx) => deleteSalesOrder(tx, parseId(req.params.id)));
  res.status(204).end();
});

export default router;
