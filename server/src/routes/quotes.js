import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { isoDate, money, parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { streamQuotePdf } from '../pdf/quotePdf.js';
import { getSalesOrder } from '../services/salesOrders.js';
import {
  acceptQuote, convertQuote, createQuote, declineQuote, deleteQuote, getQuote,
  listQuotes, reviseQuote, sendQuote, updateQuoteDraft,
} from '../services/quotes.js';

const router = Router();

const itemsSchema = z.array(z.object({
  productId: z.coerce.number().int().positive(),
  qty: z.coerce.number().int().positive().max(100_000),
  unitPrice: money,
})).min(1, 'Add at least one line item.').max(200);

const createSchema = z.object({
  customerId: z.coerce.number().int().positive({ message: 'Select a customer.' }),
  validUntil: isoDate,
  notes: text(2000).default(''),
  items: itemsSchema,
});
const updateSchema = createSchema.omit({ customerId: true });
const decisionSchema = z.object({ note: text(500).default('') });
const reviseSchema = z.object({
  changeNote: text(500).min(1, 'Explain what changed in this revision.'),
  validUntil: isoDate,
});
const convertSchema = z.object({ warehouseId: z.coerce.number().int().positive().optional() });

router.get('/', async (req, res) => {
  res.json(await listQuotes(db));
});

router.get('/:id', async (req, res) => {
  res.json(await getQuote(db, parseId(req.params.id)));
});

router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  const { id } = await withTransaction((tx) => createQuote(tx, data, req.user));
  res.status(201).json(await getQuote(db, id));
});

router.put('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const data = updateSchema.parse(req.body);
  await withTransaction((tx) => updateQuoteDraft(tx, id, data, req.user));
  res.json(await getQuote(db, id));
});

// Each lifecycle step is its own endpoint with its own rules (see services/quotes.js).
const action = (fn, schema) => async (req, res) => {
  const id = parseId(req.params.id);
  const body = schema ? schema.parse(req.body ?? {}) : undefined;
  await withTransaction((tx) => (schema ? fn(tx, id, body, req.user) : fn(tx, id, req.user)));
  res.json(await getQuote(db, id));
};
router.post('/:id/send', action(sendQuote));
router.post('/:id/accept', action(acceptQuote, decisionSchema));
router.post('/:id/decline', action(declineQuote, decisionSchema));
router.post('/:id/revise', action(reviseQuote, reviseSchema));

router.post('/:id/convert', async (req, res) => {
  const id = parseId(req.params.id);
  const data = convertSchema.parse(req.body ?? {});
  const order = await withTransaction((tx) => convertQuote(tx, id, data, req.user));
  res.status(201).json(await getSalesOrder(db, order.id));
});

router.get('/:id/pdf', async (req, res) => {
  const { version } = z.object({ version: z.coerce.number().int().positive().optional() }).parse(req.query);
  await streamQuotePdf(res, parseId(req.params.id), version);
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  await withTransaction((tx) => deleteQuote(tx, parseId(req.params.id)));
  res.status(204).end();
});

export default router;
