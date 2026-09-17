import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { unprocessable } from '../lib/httpError.js';
import { isoDate, money, parseId, text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { postJournalEntry, reverseJournalEntry } from '../services/ledger.js';

const router = Router();

router.get('/accounts', async (req, res) => {
  res.json(await db.query(
    `SELECT a.id, a.code, a.name, a.type, a.is_system,
            CASE WHEN a.type IN ('asset', 'expense') THEN COALESCE(sum(l.debit - l.credit), 0)
                 ELSE COALESCE(sum(l.credit - l.debit), 0) END::numeric(14,2) AS balance
       FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id
      GROUP BY a.id ORDER BY a.code`,
  ));
});

// Journal entries with their lines embedded (json_agg), newest first.
router.get('/journal-entries', async (req, res) => {
  const { from, to } = z.object({ from: isoDate.optional(), to: isoDate.optional() }).parse(req.query);
  res.json(await db.query(
    `SELECT e.id, e.entry_date, e.memo, e.source_type, e.source_id, e.reverses_entry_id,
            r.id AS reversed_by_entry_id, u.name AS created_by_name, e.created_at,
            sum(l.debit)::numeric(14,2) AS total,
            json_agg(json_build_object(
              'id', l.id, 'accountCode', a.code, 'accountName', a.name,
              'debit', l.debit, 'credit', l.credit, 'memo', l.memo) ORDER BY l.debit DESC, l.id) AS lines
       FROM journal_entries e
       JOIN journal_lines l ON l.entry_id = e.id
       JOIN accounts a ON a.id = l.account_id
       LEFT JOIN users u ON u.id = e.created_by
       LEFT JOIN journal_entries r ON r.reverses_entry_id = e.id
      WHERE ($1::date IS NULL OR e.entry_date >= $1) AND ($2::date IS NULL OR e.entry_date <= $2)
      GROUP BY e.id, r.id, u.name
      ORDER BY e.entry_date DESC, e.id DESC
      LIMIT 1000`,
    [from ?? null, to ?? null],
  ).then((rows) => rows.map((r) => ({
    ...r,
    // json_agg values bypass pg's NUMERIC parser, so normalise them here.
    lines: r.lines.map((l) => ({ ...l, debit: Number(l.debit), credit: Number(l.credit) })),
  }))));
});

const manualEntrySchema = z.object({
  date: isoDate,
  memo: text(300).min(1, 'Memo is required.'),
  lines: z.array(z.object({
    accountId: z.coerce.number().int().positive(),
    debit: money.default(0),
    credit: money.default(0),
    memo: text(300).default(''),
  })).min(2, 'A journal entry needs at least two lines.').max(50),
});

// Manual entries (rent, payroll, corrections) change the books directly: admin only.
router.post('/journal-entries', requireRole('admin'), async (req, res) => {
  const data = manualEntrySchema.parse(req.body);
  for (const l of data.lines) {
    if ((l.debit > 0) === (l.credit > 0)) throw unprocessable('Each line must have either a debit or a credit amount.');
  }
  // Friendly early message; the database trigger remains the real guarantee.
  const cents = (n) => Math.round(n * 100);
  const debits = data.lines.reduce((s, l) => s + cents(l.debit), 0);
  const credits = data.lines.reduce((s, l) => s + cents(l.credit), 0);
  if (debits !== credits) throw unprocessable('Debits must equal credits.');

  const entry = await withTransaction((tx) =>
    postJournalEntry(tx, { ...data, sourceType: 'manual', createdBy: req.user.id }));
  res.status(201).json(entry);
});

router.post('/journal-entries/:id/reverse', requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  const entry = await withTransaction((tx) => reverseJournalEntry(tx, id, { createdBy: req.user.id }));
  res.status(201).json(entry);
});

export default router;
