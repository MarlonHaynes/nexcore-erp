import { db } from '../db/pool.js';
import { notFound } from '../lib/httpError.js';
import {
  createDocument, drawHeader, drawParties, drawSection, drawStamp, drawTable, drawTotals,
  finalize, fmtDate, fmtMoney, getCompany,
} from './layout.js';

const METHOD_LABELS = { bank_transfer: 'Bank transfer', cheque: 'Cheque', credit_card: 'Credit card', cash: 'Cash' };

export async function streamInvoicePdf(res, id) {
  // All reads happen before the PDF starts streaming (see createDocument).
  const inv = await db.one(
    `SELECT inv.*, b.amount_paid, b.balance, b.status,
            c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone, c.address AS customer_address
       FROM invoices inv
       JOIN invoice_balances b ON b.invoice_id = inv.id
       JOIN customers c ON c.id = inv.customer_id
      WHERE inv.id = $1`,
    [id],
  );
  if (!inv) throw notFound('Invoice');
  const [items, payments, company] = await Promise.all([
    db.query(
      `SELECT p.name, p.sku, i.qty, i.unit_price, i.line_total
         FROM sales_order_items i JOIN products p ON p.id = i.product_id
        WHERE i.sales_order_id = $1 ORDER BY i.id`,
      [inv.salesOrderId],
    ),
    db.query('SELECT payment_date, amount, method, reference FROM payments WHERE invoice_id = $1 ORDER BY payment_date, id', [id]),
    getCompany(),
  ]);
  const money = (n) => fmtMoney(n, company.currency);
  const number = `INV-${inv.id}`;

  const doc = createDocument(res, { filename: `${number}.pdf`, title: `Invoice ${number}`, author: company.companyName });
  if (inv.status === 'paid') drawStamp(doc, 'PAID', '#059669');
  else if (inv.status === 'overdue') drawStamp(doc, 'OVERDUE', '#dc2626');

  drawHeader(doc, company, {
    title: 'INVOICE',
    number,
    meta: [
      ['Invoice date', fmtDate(inv.issueDate)],
      ['Due date', fmtDate(inv.dueDate)],
      ['Sales order', `SO-${inv.salesOrderId}`],
      ['Status', inv.status.toUpperCase()],
    ],
  });
  drawParties(doc, [
    { label: 'Bill to', lines: [inv.customerName, inv.customerAddress, inv.customerEmail, inv.customerPhone] },
    { label: 'Amount due', lines: [money(inv.balance), `Due ${fmtDate(inv.dueDate)}`] },
  ]);

  drawTable(
    doc,
    [
      { header: 'Description', width: 0.52 },
      { header: 'Qty', width: 0.1, align: 'right' },
      { header: 'Unit price', width: 0.18, align: 'right' },
      { header: 'Amount', width: 0.2, align: 'right' },
    ],
    items.map((i) => [{ text: i.name, sub: `SKU ${i.sku}` }, String(i.qty), money(i.unitPrice), money(i.lineTotal)]),
  );

  drawTotals(doc, [
    ['Subtotal', money(inv.subtotal)],
    [`HST (${Number(inv.taxRate)}%)`, money(inv.taxAmount)],
    ['Total', money(inv.total), { bold: true }],
    ...(inv.amountPaid > 0 ? [['Amount paid', `– ${money(inv.amountPaid)}`]] : []),
    ['Balance due', money(inv.balance), { highlight: true }],
  ]);

  if (payments.length) {
    drawSection(doc, 'Payments received', payments
      .map((p) => `${fmtDate(p.paymentDate)}  ·  ${money(p.amount)}  ·  ${METHOD_LABELS[p.method]}${p.reference ? `  ·  Ref ${p.reference}` : ''}`)
      .join('\n'));
  }
  drawSection(doc, 'Payment terms',
    `Payment is due by ${fmtDate(inv.dueDate)}. Please include ${number} as the reference with your payment.` +
    (inv.notes ? `\n${inv.notes}` : ''));

  finalize(doc, `${company.companyName}  ·  ${number}  ·  Thank you for your business.`);
}
