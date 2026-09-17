import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/pool.js';
import { conflict, notFound } from '../lib/httpError.js';
import { parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { listSalesOrders } from '../services/salesOrders.js';

const router = Router();

const customerSchema = z.object({
  name: text(200).min(1, 'Company name is required.'),
  email: z.email('Enter a valid email.').max(200),
  phone: text(50).default(''),
  address: text(300).default(''),
  industry: text(100).default(''),
  status: z.enum(['active', 'inactive']).default('active'),
  notes: text(2000).default(''),
});

// List with per-customer order counts, so the UI doesn't make N extra requests.
router.get('/', async (req, res) => {
  res.json(await db.query(
    `SELECT c.*, count(so.id)::int AS order_count
       FROM customers c LEFT JOIN sales_orders so ON so.customer_id = c.id
      GROUP BY c.id ORDER BY c.name`,
  ));
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const customer = await db.one('SELECT * FROM customers WHERE id = $1', [id]);
  if (!customer) throw notFound('Customer');
  customer.stats = await db.one(
    `SELECT (SELECT count(*) FROM sales_orders WHERE customer_id = $1)::int AS total_orders,
            (SELECT COALESCE(sum(subtotal), 0) FROM invoices WHERE customer_id = $1)::numeric(14,2) AS revenue,
            (SELECT COALESCE(sum(b.balance), 0) FROM invoice_balances b JOIN invoices i ON i.id = b.invoice_id
              WHERE i.customer_id = $1)::numeric(14,2) AS unpaid_balance`,
    [id],
  );
  customer.orders = await listSalesOrders(db, { customerId: id });
  res.json(customer);
});

router.post('/', async (req, res) => {
  const c = customerSchema.parse(req.body);
  const row = await db.one(
    `INSERT INTO customers (name, email, phone, address, industry, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [c.name, c.email, c.phone, c.address, c.industry, c.status, c.notes],
  );
  res.status(201).json(row);
});

router.put('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const c = customerSchema.parse(req.body);
  const row = await db.one(
    `UPDATE customers SET name = $2, email = $3, phone = $4, address = $5, industry = $6, status = $7, notes = $8
      WHERE id = $1 RETURNING *`,
    [id, c.name, c.email, c.phone, c.address, c.industry, c.status, c.notes],
  );
  if (!row) throw notFound('Customer');
  res.json(row);
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  try {
    const row = await db.one('DELETE FROM customers WHERE id = $1 RETURNING id', [id]);
    if (!row) throw notFound('Customer');
  } catch (err) {
    // The foreign key on sales_orders refuses to orphan order history.
    if (err.code === '23503') throw conflict('This customer has orders and cannot be deleted. Set them to inactive instead.');
    throw err;
  }
  res.status(204).end();
});

export default router;
