import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { money, parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { streamPurchaseOrderPdf } from '../pdf/purchaseOrderPdf.js';
import { paymentSchema } from './invoices.js';
import { recordSupplierPayment } from '../services/payments.js';
import {
  createPurchaseOrder, deletePurchaseOrder, getPurchaseOrder, listPurchaseOrders,
  receivePurchaseOrder, sendPurchaseOrder,
} from '../services/purchaseOrders.js';

const router = Router();

const createSchema = z.object({
  supplierId: z.coerce.number().int().positive({ message: 'Select a supplier.' }),
  warehouseId: z.coerce.number().int().positive().optional(), // receive-into; defaults to the default warehouse
  notes: text(2000).default(''),
  items: z.array(z.object({
    productId: z.coerce.number().int().positive(),
    qty: z.coerce.number().int().positive().max(100_000),
    unitCost: money,
  })).min(1, 'Add at least one item.').max(200),
});

router.get('/', async (req, res) => {
  const status = z.enum(['draft', 'sent', 'received']).optional().parse(req.query.status);
  res.json(await listPurchaseOrders(db, { status }));
});

router.get('/:id', async (req, res) => {
  res.json(await getPurchaseOrder(db, parseId(req.params.id)));
});

router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  const { id } = await withTransaction((tx) => createPurchaseOrder(tx, data, req.user));
  res.status(201).json(await getPurchaseOrder(db, id));
});

const transition = (fn) => async (req, res) => {
  const id = parseId(req.params.id);
  await withTransaction((tx) => fn(tx, id, req.user));
  res.json(await getPurchaseOrder(db, id));
};
router.post('/:id/send', transition(sendPurchaseOrder));
router.post('/:id/receive', transition(receivePurchaseOrder));

// Paying suppliers moves cash out of the business: admin only.
router.post('/:id/payments', requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  const data = paymentSchema.parse(req.body);
  const payment = await withTransaction((tx) => recordSupplierPayment(tx, id, data, req.user));
  res.status(201).json(payment);
});

router.get('/:id/pdf', async (req, res) => {
  await streamPurchaseOrderPdf(res, parseId(req.params.id));
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  await withTransaction((tx) => deletePurchaseOrder(tx, parseId(req.params.id)));
  res.status(204).end();
});

export default router;
