import { Router } from 'express';
import { z } from 'zod';
import { db, withTransaction } from '../db/pool.js';
import { text } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { seedDemoData } from '../db/seed.js';

const router = Router();

const SETTINGS_SELECT = `
  SELECT company_name, company_email, company_phone, company_address, currency, tax_rate,
         default_payment_terms, fiscal_year_start, low_stock_alert, email_notifications
    FROM settings`;

const settingsSchema = z.object({
  companyName: text(200).min(1, 'Company name is required.'),
  companyEmail: text(200).default(''),
  companyPhone: text(50).default(''),
  companyAddress: text(300).default(''),
  currency: z.enum(['CAD', 'USD', 'EUR', 'GBP', 'AUD']),
  taxRate: z.coerce.number().min(0).max(100),
  defaultPaymentTerms: z.coerce.number().int().min(1).max(365),
  fiscalYearStart: z.string().regex(/^(0[1-9]|1[0-2])$/),
  lowStockAlert: z.boolean(),
  emailNotifications: z.boolean(),
});

router.get('/settings', async (req, res) => {
  res.json(await db.one(SETTINGS_SELECT));
});

router.put('/settings', requireRole('admin'), async (req, res) => {
  const s = settingsSchema.parse(req.body);
  await db.query(
    `UPDATE settings SET company_name = $1, company_email = $2, company_phone = $3, company_address = $4,
            currency = $5, tax_rate = $6, default_payment_terms = $7, fiscal_year_start = $8,
            low_stock_alert = $9, email_notifications = $10, updated_at = now()`,
    [s.companyName, s.companyEmail, s.companyPhone, s.companyAddress, s.currency, s.taxRate,
      s.defaultPaymentTerms, s.fiscalYearStart, s.lowStockAlert, s.emailNotifications],
  );
  res.json(await db.one(SETTINGS_SELECT));
});

// Wipes all business data and re-creates the demo dataset (dates relative to today).
router.post('/admin/reset-demo', requireRole('admin'), async (req, res) => {
  await withTransaction((tx) => seedDemoData(tx));
  res.status(204).end();
});

export default router;
