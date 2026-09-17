import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/pool.js';
import { conflict, notFound } from '../lib/httpError.js';
import { parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { listPurchaseOrders } from '../services/purchaseOrders.js';

const router = Router();

const supplierSchema = z.object({
  name: text(200).min(1, 'Company name is required.'),
  contact: text(200).min(1, 'Contact person is required.'),
  email: z.email('Enter a valid email.').max(200),
  phone: text(50).default(''),
  address: text(300).default(''),
  leadTime: z.coerce.number().int().min(0).max(365).default(7),
  paymentTerms: z.enum(['Net-15', 'Net-30', 'Net-45', 'Net-60', 'COD', 'Prepaid']).default('Net-30'),
  status: z.enum(['active', 'inactive']).default('active'),
  notes: text(2000).default(''),
});

const SUPPLIER_COLUMNS = `s.id, s.name, s.contact, s.email, s.phone, s.address, s.lead_time_days AS lead_time,
  s.payment_terms, s.status, s.notes, s.created_at`;

router.get('/', async (req, res) => {
  res.json(await db.query(
    `SELECT ${SUPPLIER_COLUMNS}, count(po.id)::int AS po_count
       FROM suppliers s LEFT JOIN purchase_orders po ON po.supplier_id = s.id
      GROUP BY s.id ORDER BY s.name`,
  ));
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const supplier = await db.one(`SELECT ${SUPPLIER_COLUMNS} FROM suppliers s WHERE s.id = $1`, [id]);
  if (!supplier) throw notFound('Supplier');
  supplier.pos = await listPurchaseOrders(db, { supplierId: id });
  supplier.totalSpend = (await db.one(
    `SELECT COALESCE(sum(t.total), 0)::numeric(14,2) AS v
       FROM purchase_orders po JOIN purchase_order_totals t ON t.purchase_order_id = po.id
      WHERE po.supplier_id = $1 AND po.status = 'received'`,
    [id],
  )).v;
  res.json(supplier);
});

router.post('/', async (req, res) => {
  const s = supplierSchema.parse(req.body);
  const { id } = await db.one(
    `INSERT INTO suppliers (name, contact, email, phone, address, lead_time_days, payment_terms, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [s.name, s.contact, s.email, s.phone, s.address, s.leadTime, s.paymentTerms, s.status, s.notes],
  );
  res.status(201).json({ id });
});

router.put('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const s = supplierSchema.parse(req.body);
  const row = await db.one(
    `UPDATE suppliers SET name = $2, contact = $3, email = $4, phone = $5, address = $6,
            lead_time_days = $7, payment_terms = $8, status = $9, notes = $10
      WHERE id = $1 RETURNING id`,
    [id, s.name, s.contact, s.email, s.phone, s.address, s.leadTime, s.paymentTerms, s.status, s.notes],
  );
  if (!row) throw notFound('Supplier');
  res.json(row);
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  try {
    const row = await db.one('DELETE FROM suppliers WHERE id = $1 RETURNING id', [id]);
    if (!row) throw notFound('Supplier');
  } catch (err) {
    if (err.code === '23503') throw conflict('This supplier has purchase orders and cannot be deleted. Set them to inactive instead.');
    throw err;
  }
  res.status(204).end();
});

export default router;
