import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { db } from './db/pool.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import customerRoutes from './routes/customers.js';
import supplierRoutes from './routes/suppliers.js';
import productRoutes from './routes/products.js';
import salesOrderRoutes from './routes/salesOrders.js';
import purchaseOrderRoutes from './routes/purchaseOrders.js';
import invoiceRoutes from './routes/invoices.js';
import ledgerRoutes from './routes/ledger.js';
import reportRoutes from './routes/reports.js';
import settingsRoutes from './routes/settings.js';
import quoteRoutes from './routes/quotes.js';
import inventoryRoutes from './routes/inventory.js';

// The app is built separately from index.js (which calls listen) so tests can
// import it and send requests without opening a network port.
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Behind Railway/Vercel proxies: trust X-Forwarded-* so rate limiting sees
  // the real client IP and secure cookies work over the proxied HTTPS.
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // Public routes
  app.get('/api/health', async (req, res) => {
    await db.one('SELECT 1');
    res.json({ status: 'ok' });
  });
  app.use('/api/auth', authRoutes);

  // Everything below requires a valid session.
  app.use('/api', requireAuth);
  app.use('/api/customers', customerRoutes);
  app.use('/api/suppliers', supplierRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/quotes', quoteRoutes);
  app.use('/api/sales-orders', salesOrderRoutes);
  app.use('/api/purchase-orders', purchaseOrderRoutes);
  app.use('/api/invoices', invoiceRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api', ledgerRoutes);   // /api/accounts, /api/journal-entries
  app.use('/api', settingsRoutes); // /api/settings, /api/admin/reset-demo
  app.use('/api', inventoryRoutes); // /api/warehouses, /api/stock-transfers, /api/reorder-alerts, …

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorHandler);
  return app;
}
