import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { notFound } from '../lib/httpError.js';
import { isoDate, parseId, positiveMoney, text } from '../lib/validation.js';
import { streamInvoicePdf } from '../pdf/invoicePdf.js';
import { recordCustomerPayment } from '../services/payments.js';

const router = Router();

export const paymentSchema = z.object({
  amount: positiveMoney,
  date: isoDate.optional(),
  method: z.enum(['bank_transfer', 'cheque', 'credit_card', 'cash']).default('bank_transfer'),
  reference: text(100).default(''),
});

const INVOICE_SELECT = `
  SELECT inv.id, inv.sales_order_id AS order_id, inv.customer_id, c.name AS customer_name,
         inv.issue_date, inv.due_date, inv.subtotal, inv.tax_rate, inv.tax_amount, inv.total,
         b.amount_paid, b.balance, b.status, b.last_payment_date AS paid_date, inv.notes
    FROM invoices inv
    JOIN customers c ON c.id = inv.customer_id
    JOIN invoice_balances b ON b.invoice_id = inv.id`;

router.get('/', async (req, res) => {
  res.json(await db.query(`${INVOICE_SELECT} ORDER BY inv.id DESC`));
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const invoice = await db.one(`${INVOICE_SELECT} WHERE inv.id = $1`, [id]);
  if (!invoice) throw notFound('Invoice');
  invoice.payments = await db.query(
    'SELECT id, payment_date, amount, method, reference FROM payments WHERE invoice_id = $1 ORDER BY payment_date, id',
    [id],
  );
  res.json(invoice);
});

// Recording customer receipts is day-to-day work, so staff may do it.
router.post('/:id/payments', async (req, res) => {
  const id = parseId(req.params.id);
  const data = paymentSchema.parse(req.body);
  const payment = await withTransaction((tx) => recordCustomerPayment(tx, id, data, req.user));
  res.status(201).json(payment);
});

router.get('/:id/pdf', async (req, res) => {
  await streamInvoicePdf(res, parseId(req.params.id));
});

export default router;
