import { ZodError } from 'zod';
import { HttpError } from '../lib/httpError.js';

// Postgres error codes → HTTP. The database is the last line of defence for
// business rules, so its rejections become meaningful client errors instead
// of generic 500s.
const PG_ERRORS = {
  23505: { status: 409, message: 'A record with that value already exists.' },        // unique_violation
  23503: { status: 409, message: 'This record is referenced by other records.' },     // foreign_key_violation
  23514: { status: 422, message: 'The change violates a data integrity rule.' },      // check_violation
  23001: { status: 409, message: 'This record cannot be modified.' },                 // restrict_violation
  '22P02': { status: 400, message: 'Invalid input value.' },                          // invalid_text_representation
};

// Friendlier messages for specific named constraints.
const CONSTRAINT_MESSAGES = {
  products_sku_key: 'That SKU is already in use by another product.',
  users_email_key: 'A user with that email already exists.',
  invoices_sales_order_id_key: 'This sales order has already been invoiced.',
  journal_entries_one_posting_per_source: 'This document has already been posted to the ledger.',
  journal_entries_reverses_entry_id_key: 'This journal entry has already been reversed.',
  quotes_sales_order_id_key: 'This quote has already been converted to a sales order.',
  warehouses_code_key: 'A warehouse with that code already exists.',
  warehouses_check: 'The default warehouse cannot be deactivated.',
  stock_levels_qty_on_hand_check: 'Not enough stock in that warehouse.',
};

// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by their 4 arguments.
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed.',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }

  // Malformed JSON body (thrown by express.json()).
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON.' });
  }

  if (CONSTRAINT_MESSAGES[err.constraint]) {
    return res.status(409).json({ error: CONSTRAINT_MESSAGES[err.constraint], constraint: err.constraint });
  }

  const pgError = PG_ERRORS[err.code];
  if (pgError) {
    // Our own RAISE EXCEPTION messages (e.g. "Journal entry 12 is unbalanced")
    // are written for humans, so pass them through; otherwise use the generic text.
    const fromOurTrigger = err.where?.includes('PL/pgSQL');
    return res.status(pgError.status).json({
      error: fromOurTrigger ? err.message : pgError.message,
      constraint: err.constraint,
    });
  }

  console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(500).json({ error: 'Internal server error.' });
}
