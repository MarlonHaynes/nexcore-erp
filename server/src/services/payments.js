import { notFound, unprocessable } from '../lib/httpError.js';
import { ACCOUNTS, postJournalEntry } from './ledger.js';

/**
 * Customer pays (part of) an invoice:  Dr Cash / Cr Accounts Receivable.
 * The invoice row is locked first, so two simultaneous payments are processed
 * one after the other and cannot together exceed the balance.
 */
export async function recordCustomerPayment(tx, invoiceId, { amount, date, method, reference = '' }, user) {
  const inv = await tx.one(
    `SELECT inv.id, inv.issue_date, c.name AS customer_name
       FROM invoices inv JOIN customers c ON c.id = inv.customer_id
      WHERE inv.id = $1 FOR UPDATE OF inv`,
    [invoiceId],
  );
  if (!inv) throw notFound('Invoice');

  // Balance and the comparisons are done in SQL (NUMERIC), after the lock.
  const check = await tx.one(
    `SELECT b.balance, $2::numeric > b.balance AS exceeds, COALESCE($3::date, CURRENT_DATE) AS pay_date,
            COALESCE($3::date, CURRENT_DATE) < $4::date AS before_issue,
            COALESCE($3::date, CURRENT_DATE) > CURRENT_DATE AS in_future
       FROM invoice_balances b WHERE b.invoice_id = $1`,
    [invoiceId, amount, date ?? null, inv.issueDate],
  );
  if (check.balance <= 0) throw unprocessable(`INV-${invoiceId} is already paid in full.`);
  if (check.exceeds) throw unprocessable(`Payment exceeds the outstanding balance of ${check.balance.toFixed(2)}.`);
  if (check.beforeIssue) throw unprocessable('Payment date cannot be before the invoice date.');
  if (check.inFuture) throw unprocessable('Payment date cannot be in the future.');

  const payment = await tx.one(
    `INSERT INTO payments (invoice_id, payment_date, amount, method, reference, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, payment_date, amount`,
    [invoiceId, check.payDate, amount, method, reference, user.id],
  );
  await postJournalEntry(tx, {
    date: payment.paymentDate,
    memo: `Payment received — INV-${invoiceId} (${inv.customerName})`,
    sourceType: 'customer_payment',
    sourceId: payment.id,
    createdBy: user.id,
    lines: [
      { account: ACCOUNTS.CASH, debit: payment.amount },
      { account: ACCOUNTS.ACCOUNTS_RECEIVABLE, credit: payment.amount },
    ],
  });
  return payment;
}

/** We pay a supplier for a received PO:  Dr Accounts Payable / Cr Cash. */
export async function recordSupplierPayment(tx, purchaseOrderId, { amount, date, method, reference = '' }, user) {
  const po = await tx.one(
    `SELECT po.id, po.status, po.received_on, s.name AS supplier_name
       FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
      WHERE po.id = $1 FOR UPDATE OF po`,
    [purchaseOrderId],
  );
  if (!po) throw notFound('Purchase order');
  if (po.status !== 'received') throw unprocessable('Only received purchase orders can be paid: nothing is owed until goods arrive.');

  const check = await tx.one(
    `SELECT b.balance, $2::numeric > b.balance AS exceeds, COALESCE($3::date, CURRENT_DATE) AS pay_date,
            COALESCE($3::date, CURRENT_DATE) < $4::date AS before_receipt,
            COALESCE($3::date, CURRENT_DATE) > CURRENT_DATE AS in_future
       FROM purchase_order_balances b WHERE b.purchase_order_id = $1`,
    [purchaseOrderId, amount, date ?? null, po.receivedOn],
  );
  if (check.balance <= 0) throw unprocessable(`PO-${purchaseOrderId} is already paid in full.`);
  if (check.exceeds) throw unprocessable(`Payment exceeds the outstanding balance of ${check.balance.toFixed(2)}.`);
  if (check.beforeReceipt) throw unprocessable('Payment date cannot be before the goods were received.');
  if (check.inFuture) throw unprocessable('Payment date cannot be in the future.');

  const payment = await tx.one(
    `INSERT INTO payments (purchase_order_id, payment_date, amount, method, reference, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, payment_date, amount`,
    [purchaseOrderId, check.payDate, amount, method, reference, user.id],
  );
  await postJournalEntry(tx, {
    date: payment.paymentDate,
    memo: `Supplier payment — PO-${purchaseOrderId} (${po.supplierName})`,
    sourceType: 'supplier_payment',
    sourceId: payment.id,
    createdBy: user.id,
    lines: [
      { account: ACCOUNTS.ACCOUNTS_PAYABLE, debit: payment.amount },
      { account: ACCOUNTS.CASH, credit: payment.amount },
    ],
  });
  return payment;
}
