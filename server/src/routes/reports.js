import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/pool.js';
import { badRequest } from '../lib/httpError.js';
import { isoDate } from '../lib/validation.js';
import { arAging, dashboard, inventoryValuation, monthlyTrend, profitAndLoss, trialBalance } from '../services/reports.js';

const router = Router();

// "Today" comes from the database (in APP_TIMEZONE) so the API and SQL agree.
const today = async () => (await db.one('SELECT CURRENT_DATE AS d')).d;

router.get('/dashboard', async (req, res) => {
  res.json(await dashboard(db));
});

router.get('/trial-balance', async (req, res) => {
  const { asOf } = z.object({ asOf: isoDate.optional() }).parse(req.query);
  res.json(await trialBalance(db, asOf ?? await today()));
});

router.get('/profit-loss', async (req, res) => {
  const q = z.object({ from: isoDate.optional(), to: isoDate.optional() }).parse(req.query);
  const to = q.to ?? await today();
  const from = q.from ?? `${to.slice(0, 4)}-01-01`; // default: year to date
  if (from > to) throw badRequest('"from" must be on or before "to".');
  res.json(await profitAndLoss(db, from, to));
});

router.get('/ar-aging', async (req, res) => {
  const { asOf } = z.object({ asOf: isoDate.optional() }).parse(req.query);
  res.json(await arAging(db, asOf ?? await today()));
});

router.get('/monthly', async (req, res) => {
  const { months } = z.object({ months: z.coerce.number().int().min(1).max(36).default(8) }).parse(req.query);
  res.json(await monthlyTrend(db, months));
});

router.get('/inventory', async (req, res) => {
  res.json(await inventoryValuation(db));
});

export default router;
