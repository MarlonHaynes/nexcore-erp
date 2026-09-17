import { notFound, unprocessable } from '../lib/httpError.js';

// Chart-of-accounts codes used by automatic postings (see 002_general_ledger.sql).
export const ACCOUNTS = {
  CASH: '1000',
  ACCOUNTS_RECEIVABLE: '1200',
  INVENTORY: '1300',
  ACCOUNTS_PAYABLE: '2000',
  HST_PAYABLE: '2100',
  OWNERS_CAPITAL: '3000',
  SALES_REVENUE: '4000',
  COGS: '5000',
  INVENTORY_ADJUSTMENTS: '5100',
};

/**
 * The single entry point for writing to the general ledger.
 * Must be called with a transaction client (`tx`) so the entry commits or
 * rolls back together with the business document that caused it.
 *
 * lines: [{ account: '1200' | accountId: 7, debit?: n, credit?: n, memo? }]
 * Zero-amount lines are dropped (e.g. tax on a 0%-tax invoice).
 *
 * Balance is NOT checked here: the deferred constraint trigger checks it at
 * COMMIT for every writer, so there is one source of truth for the rule.
 */
export async function postJournalEntry(tx, { date, memo, sourceType, sourceId = null, reversesEntryId = null, createdBy = null, lines }) {
  const cleanLines = lines
    .map((l) => ({ code: l.account ?? null, account_id: l.accountId ?? null, debit: l.debit ?? 0, credit: l.credit ?? 0, memo: l.memo ?? '' }))
    .filter((l) => l.debit !== 0 || l.credit !== 0);

  const entry = await tx.one(
    `INSERT INTO journal_entries (entry_date, memo, source_type, source_id, reverses_entry_id, created_by)
     VALUES (COALESCE($1::date, CURRENT_DATE), $2, $3, $4, $5, $6)
     RETURNING id, entry_date`,
    [date ?? null, memo, sourceType, sourceId, reversesEntryId, createdBy],
  );

  // jsonb_to_recordset turns the JS array into rows, so all lines insert in
  // one statement. Accounts are resolved by code or id inside the same query.
  const inserted = await tx.query(
    `INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo)
     SELECT $1, a.id, l.debit, l.credit, l.memo
       FROM jsonb_to_recordset($2::jsonb) AS l(code text, account_id integer, debit numeric, credit numeric, memo text)
       JOIN accounts a ON a.code = l.code OR a.id = l.account_id
     RETURNING id`,
    [entry.id, JSON.stringify(cleanLines)],
  );
  if (inserted.length !== cleanLines.length) {
    throw unprocessable('Journal entry references an unknown account.');
  }
  return entry;
}

/** Creates the mirror image of an entry (debits ↔ credits). The original stays untouched. */
export async function reverseJournalEntry(tx, entryId, { date, createdBy, memo } = {}) {
  const original = await tx.one('SELECT id, memo, source_type FROM journal_entries WHERE id = $1', [entryId]);
  if (!original) throw notFound('Journal entry');
  if (original.sourceType === 'reversal') throw unprocessable('A reversal cannot itself be reversed.');
  // Automatic postings are corrected through their documents, not by hand,
  // otherwise the ledger would disagree with the invoice/PO it came from.
  if (original.sourceType !== 'manual') {
    throw unprocessable('Only manual journal entries can be reversed. System postings are tied to their source documents.');
  }

  const lines = await tx.query('SELECT account_id, debit, credit, memo FROM journal_lines WHERE entry_id = $1', [entryId]);
  return postJournalEntry(tx, {
    date,
    memo: memo || `Reversal of JE-${entryId}: ${original.memo}`,
    sourceType: 'reversal',
    reversesEntryId: entryId,
    createdBy,
    lines: lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, memo: l.memo })),
  });
}
