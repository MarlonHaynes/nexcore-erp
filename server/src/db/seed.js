import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { migrate } from './migrate.js';
import { pool, withTransaction } from './pool.js';
import { ACCOUNTS, postJournalEntry } from '../services/ledger.js';
import { createProduct } from '../services/products.js';
import {
  confirmSalesOrder, createSalesOrder, invoiceSalesOrder, shipSalesOrder,
} from '../services/salesOrders.js';
import {
  createPurchaseOrder, receivePurchaseOrder, sendPurchaseOrder,
} from '../services/purchaseOrders.js';
import { recordCustomerPayment, recordSupplierPayment } from '../services/payments.js';

// Demo dataset. Instead of inserting ledger rows directly, it replays ~8 months
// of business activity through the SAME service functions the API uses, so
// every journal entry is produced by real posting logic and the books balance
// by construction. Dates are relative to today, so charts are never empty.

const DEMO_PASSWORDS = { admin: 'admin123', staff: 'staff123' };

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function seedDemoData(tx) {
  // TRUNCATE is used (not DELETE) because it bypasses the ledger's
  // immutability triggers — this is the one sanctioned way to wipe the books.
  await tx.query(`
    TRUNCATE journal_lines, journal_entries, payments, invoices,
             sales_order_items, sales_orders, purchase_order_items, purchase_orders,
             stock_movements, products, suppliers, customers, settings, users
    RESTART IDENTITY CASCADE`);

  const { today } = await tx.one('SELECT CURRENT_DATE AS today');
  const ago = (n) => addDays(today, -n);

  // ── Users ──────────────────────────────────────────────────────────────────
  const [adminHash, staffHash] = await Promise.all([
    bcrypt.hash(DEMO_PASSWORDS.admin, 10),
    bcrypt.hash(DEMO_PASSWORDS.staff, 10),
  ]);
  const users = await tx.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES
       ('Marlon Haynes', 'admin@nexcore.io',  $1, 'admin'),
       ('Jane Williams', 'jane@nexcore.io',   $2, 'staff'),
       ('Carlos Reyes',  'carlos@nexcore.io', $2, 'staff')
     RETURNING id, role`,
    [adminHash, staffHash],
  );
  const admin = users[0];

  await tx.query(
    `INSERT INTO settings (company_name, company_email, company_phone, company_address, currency, tax_rate, default_payment_terms)
     VALUES ('NexCore Industrial Supply', 'info@nexcore.io', '416-555-0001', '250 Front St W, Toronto, ON M5V 3G5', 'CAD', 13, 30)`,
  );

  // ── Master data ────────────────────────────────────────────────────────────
  await tx.query(`
    INSERT INTO customers (name, email, phone, address, industry, status, notes, created_at) VALUES
      ('Apex Retail Group',     'orders@apexretail.com',  '416-555-0101', '100 Bay St, Toronto, ON M5J 2T3',       'Retail',        'active',   'Key account. Net-30 terms.', now() - interval '300 days'),
      ('BlueSky Distributors',  'procurement@bluesky.ca', '905-555-0202', '50 Commerce Blvd, Mississauga, ON L4W', 'Distribution',  'active',   'Preferred shipping: Purolator.', now() - interval '290 days'),
      ('Cedar Point Wholesale', 'buying@cedarpoint.com',  '647-555-0303', '200 Industrial Rd, Brampton, ON L6T',   'Wholesale',     'active',   '', now() - interval '280 days'),
      ('Delta Supply Co.',      'orders@deltasupply.com', '416-555-0404', '75 King St W, Toronto, ON M5K 1A1',     'Supply Chain',  'active',   'Annual contract customer.', now() - interval '270 days'),
      ('Eastview Logistics',    'ops@eastview.ca',        '905-555-0505', '300 Airport Rd, Oakville, ON L6L',      'Logistics',     'active',   '', now() - interval '200 days'),
      ('Falcon Industries',     'purchase@falconind.com', '613-555-0606', '900 Merivale Rd, Ottawa, ON K2G',       'Manufacturing', 'active',   'Requires PO on all orders.', now() - interval '190 days'),
      ('GridTech Solutions',    'supply@gridtech.io',     '780-555-0707', '10180 101 St NW, Edmonton, AB T5J',     'Technology',    'inactive', 'Account on hold.', now() - interval '150 days')`);

  await tx.query(`
    INSERT INTO suppliers (name, contact, email, phone, address, lead_time_days, payment_terms, status, notes, created_at) VALUES
      ('Global Parts Inc.',   'Mark Chen',  'mark@globalparts.com',       '416-555-1001', '500 Lakeshore Blvd, Toronto, ON M6K',  7,  'Net-30', 'active', 'Primary sensor supplier.', now() - interval '310 days'),
      ('TechSource Canada',   'Sarah Kim',  'sarah@techsource.ca',        '604-555-1002', '1200 W Georgia St, Vancouver, BC V6E', 14, 'Net-45', 'active', '', now() - interval '305 days'),
      ('Northern Components', 'David Roy',  'david@northcomp.ca',         '514-555-1003', '800 René-Lévesque, Montreal, QC H3B',  10, 'Net-30', 'active', 'Good pricing on hardware.', now() - interval '300 days'),
      ('Pacific Electronics', 'Amy Tanaka', 'amy@pacificelectronics.com', '778-555-1004', '1066 W Hastings, Vancouver, BC V6E',   21, 'Net-60', 'active', '', now() - interval '295 days')`);

  // Opening capital: the owner puts cash into the business.
  await postJournalEntry(tx, {
    date: ago(250), memo: 'Opening balance — owner capital contribution', sourceType: 'opening_balance',
    createdBy: admin.id,
    lines: [{ account: ACCOUNTS.CASH, debit: 75000 }, { account: ACCOUNTS.OWNERS_CAPITAL, credit: 75000 }],
  });

  // Products with opening stock (posted as Dr Inventory / Cr Owner's Capital).
  const products = [
    ['ISM-001', 'Industrial Sensor Module', 'Electronics', 249.99, 110.00, 156, 20, 1, 'High-precision industrial IoT sensor', '8901234567890'],
    ['WGU-002', 'Wireless Gateway Unit', 'Electronics', 599.99, 265.00, 11, 15, 2, 'Industrial wireless communication gateway', '8901234567891'],
    ['PS-024', 'Power Supply 24V DC', 'Power', 89.99, 32.00, 322, 50, 1, '24V regulated DC power supply 5A', '8901234567892'],
    ['MBK-010', 'Mounting Bracket Kit', 'Hardware', 34.99, 11.00, 52, 30, 3, 'Universal DIN rail mounting bracket set', '8901234567893'],
    ['CPD-007', 'Control Panel Display 7"', 'Electronics', 399.99, 172.00, 93, 10, 2, '7-inch industrial touchscreen HMI display', '8901234567894'],
    ['CA-002', 'Cable Assembly 2m', 'Cables', 19.99, 5.50, 610, 100, 3, 'M12 4-pin sensor cable, 2 metre', '8901234567895'],
    ['RM-008', 'Relay Module 8-Channel', 'Electronics', 149.99, 58.00, 15, 20, 1, '8-channel 24V relay control module', '8901234567896'],
    ['DR-035', 'DIN Rail 35mm 1m', 'Hardware', 14.99, 4.50, 380, 60, 3, 'Steel 35mm symmetrical DIN mounting rail', '8901234567897'],
    ['ES-008', 'Ethernet Switch 8-Port', 'Networking', 189.99, 82.00, 42, 10, 4, 'Industrial unmanaged 8-port PoE switch', '8901234567898'],
    ['SP-DIN', 'Surge Protector Panel', 'Power', 79.99, 28.00, 16, 15, 1, 'DIN rail mounted surge protection device', '8901234567899'],
    ['TT-420', 'Temperature Transmitter', 'Sensors', 329.99, 145.00, 62, 10, 1, '4-20mA temperature transmitter -40°C to 200°C', '8901234567900'],
    ['PS-010', 'Pressure Sensor 0-10bar', 'Sensors', 219.99, 95.00, 52, 10, 2, 'Flush diaphragm pressure transmitter', '8901234567901'],
  ];
  const productIds = [];
  const price = {};
  const cost = {};
  for (const [sku, name, category, p, c, stock, minStock, supplierId, description, barcode] of products) {
    const { id } = await createProduct(tx, { sku, name, category, price: p, cost: c, stock, minStock, supplierId, description, barcode }, admin, { date: ago(245) });
    productIds.push(id);
    price[id] = p;
    cost[id] = c;
  }
  const P = (n) => productIds[n - 1]; // 1-based product number → id

  // ── Purchasing ─────────────────────────────────────────────────────────────
  // [supplierId, orderedDaysAgo, items [productNo, qty], lifecycle]
  const purchaseOrders = [
    [1, 200, [[1, 40], [7, 10]], { sent: 198, received: 190, paid: 160 }, 'Sensor restock'],
    [2, 150, [[2, 20], [5, 15]], { sent: 148, received: 135, paid: 105 }, 'Gateway reorder'],
    [4, 95, [[9, 20]], { sent: 94, received: 80 }, 'Switch order'],
    [3, 12, [[4, 75], [8, 100]], { sent: 10 }, 'Hardware restock'],
    [1, 2, [[10, 25], [7, 15]], {}, ''],
  ];
  for (const [supplierId, orderedAgo, items, life, notes] of purchaseOrders) {
    const { id } = await createPurchaseOrder(tx, {
      supplierId, notes, items: items.map(([n, qty]) => ({ productId: P(n), qty, unitCost: cost[P(n)] })),
    }, admin, { date: ago(orderedAgo) });
    if (life.sent) await sendPurchaseOrder(tx, id, admin, { date: ago(life.sent) });
    if (life.received) await receivePurchaseOrder(tx, id, admin, { date: ago(life.received) });
    if (life.paid) {
      const { total } = await tx.one('SELECT total FROM purchase_order_totals WHERE purchase_order_id = $1', [id]);
      await recordSupplierPayment(tx, id, { amount: total, date: ago(life.paid), method: 'bank_transfer', reference: `EFT-${id}` }, admin);
    }
  }

  // ── Sales ──────────────────────────────────────────────────────────────────
  // stage: how far through draft → confirmed → shipped → invoiced the order got.
  // pay: 'full' | 'partial' | undefined (unpaid). Invoices issue 4 days after the order.
  const salesOrders = [
    [1, 225, [[5, 15], [1, 10]], 'invoiced', 'full', 'Q3 bulk order'],
    [4, 210, [[5, 10], [2, 5]], 'invoiced', 'full', 'Annual contract'],
    [2, 196, [[1, 8], [3, 12]], 'invoiced', 'full', ''],
    [3, 182, [[2, 3], [6, 50]], 'invoiced', 'full', 'Urgent delivery'],
    [6, 170, [[11, 10], [12, 8]], 'invoiced', 'full', 'Requires BOL'],
    [1, 158, [[1, 10], [5, 3]], 'invoiced', 'full', 'Q4 order'],
    [5, 140, [[9, 10], [3, 20]], 'invoiced', 'full', ''],
    [4, 128, [[2, 6], [7, 10]], 'invoiced', 'full', ''],
    [2, 115, [[3, 25], [8, 60], [4, 40]], 'invoiced', 'full', ''],
    [6, 100, [[11, 6], [1, 12]], 'invoiced', 'full', ''],
    [3, 88, [[5, 8], [6, 80]], 'invoiced', 'full', ''],
    [1, 74, [[2, 4], [9, 6], [10, 10]], 'invoiced', undefined, 'Follow-up sent'],
    [4, 62, [[5, 12], [12, 6]], 'invoiced', undefined, ''],
    [5, 50, [[7, 8], [3, 15]], 'invoiced', 'partial', ''],
    [2, 40, [[1, 6], [11, 4]], 'invoiced', 'full', ''],
    [6, 30, [[2, 5], [5, 5]], 'invoiced', undefined, ''],
    [3, 20, [[12, 10], [9, 4]], 'invoiced', undefined, ''],
    [1, 9, [[1, 5], [3, 10]], 'shipped', undefined, ''],
    [5, 7, [[9, 8], [3, 10]], 'shipped', undefined, 'Deliver to dock 4'],
    [2, 5, [[3, 20]], 'confirmed', undefined, ''],
    [3, 3, [[7, 6]], 'confirmed', undefined, ''],
    [1, 1, [[11, 5], [12, 6]], 'draft', undefined, 'Pending approval'],
  ];
  const STAGES = ['draft', 'confirmed', 'shipped', 'invoiced'];
  for (const [i, [customerId, orderedAgo, items, stage, pay, notes]] of salesOrders.entries()) {
    const author = users[i % users.length];
    const { id } = await createSalesOrder(tx, {
      customerId, notes, items: items.map(([n, qty]) => ({ productId: P(n), qty, unitPrice: price[P(n)] })),
    }, author, { date: ago(orderedAgo) });

    const reached = STAGES.indexOf(stage);
    if (reached >= 1) await confirmSalesOrder(tx, id, author, { date: ago(orderedAgo - 1) });
    if (reached >= 2) await shipSalesOrder(tx, id, author, { date: ago(Math.max(orderedAgo - 3, 0)) });
    if (reached >= 3) {
      const invoice = await invoiceSalesOrder(tx, id, admin, { date: ago(orderedAgo - 4) });
      if (pay === 'full') {
        await recordCustomerPayment(tx, invoice.id, { amount: invoice.total, date: ago(orderedAgo - 25), method: 'bank_transfer', reference: `RCPT-${invoice.id}` }, author);
      } else if (pay === 'partial') {
        await recordCustomerPayment(tx, invoice.id, { amount: 1000, date: ago(orderedAgo - 24), method: 'cheque', reference: 'CHQ-20418' }, author);
      }
    }
  }

  // ── Operating expenses (manual journal entries, paid from cash) ───────────
  // One query, not Promise.all: a transaction uses a single connection, which
  // can only run one statement at a time.
  const acct = Object.fromEntries((await tx.query('SELECT code, id FROM accounts')).map((a) => [a.code, a.id]));
  const [rent, payroll, utilities, cash] = [acct['6000'], acct['6100'], acct['6200'], acct[ACCOUNTS.CASH]];
  const monthStarts = await tx.query(
    `SELECT to_char(m, 'YYYY-MM-DD') AS d, to_char(m, 'FMMonth YYYY') AS label
       FROM generate_series(date_trunc('month', CURRENT_DATE) - interval '7 months', date_trunc('month', CURRENT_DATE), interval '1 month') m`,
  );
  const expenses = [
    [0, rent, 1500, 'Office & warehouse lease'],
    [9, utilities, 240, 'Hydro & internet'],
    [24, payroll, 2400, 'Payroll'],
  ];
  for (const { d, label } of monthStarts) {
    for (const [offset, account, amount, what] of expenses) {
      const date = addDays(d, offset);
      if (date > today) continue;
      await postJournalEntry(tx, {
        date, memo: `${what} — ${label}`, sourceType: 'manual', createdBy: admin.id,
        lines: [{ accountId: account, debit: amount }, { accountId: cash, credit: amount }],
      });
    }
  }
}

// Run directly: `npm run seed` (applies migrations first).
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await migrate();
    await withTransaction((tx) => seedDemoData(tx));
    console.log('Demo data seeded. Log in with admin@nexcore.io / admin123');
  } catch (err) {
    console.error('Seeding failed:', err.message, err.details ?? '');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
