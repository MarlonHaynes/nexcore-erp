import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { migrate } from './migrate.js';
import { pool, withTransaction } from './pool.js';
import { ACCOUNTS, postJournalEntry } from '../services/ledger.js';
import { createProduct } from '../services/products.js';
import { transferStock } from '../services/inventory.js';
import {
  confirmSalesOrder, createSalesOrder, invoiceSalesOrder, shipSalesOrder,
} from '../services/salesOrders.js';
import {
  createPurchaseOrder, receivePurchaseOrder, sendPurchaseOrder,
} from '../services/purchaseOrders.js';
import { recordCustomerPayment, recordSupplierPayment } from '../services/payments.js';
import {
  acceptQuote, convertQuote, createQuote, declineQuote, reviseQuote, sendQuote, updateQuoteDraft,
} from '../services/quotes.js';

// Demo dataset. Instead of inserting ledger rows directly, it replays ~8 months
// of business activity through the SAME service functions the API uses, so
// every journal entry and cost is produced by real business logic and the
// books balance by construction. Dates are relative to today.
//
// Events are collected into a timeline and replayed in DATE ORDER. That
// matters with weighted-average costing: a shipment's cost depends on which
// receipts happened before it, so history must be replayed the way it happened.

const DEMO_PASSWORDS = { admin: 'admin123', staff: 'staff123' };

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function seedDemoData(tx) {
  // TRUNCATE is used (not DELETE) because it bypasses the ledger's and quotes'
  // immutability triggers — this is the one sanctioned way to wipe history.
  await tx.query(`
    TRUNCATE journal_lines, journal_entries, payments, invoices,
             quote_items, quote_versions, quotes,
             sales_order_items, sales_orders, purchase_order_items, purchase_orders,
             stock_transfers, stock_movements, stock_levels, warehouses,
             products, suppliers, customers, settings, users
    RESTART IDENTITY CASCADE`);

  const { today } = await tx.one('SELECT CURRENT_DATE AS today');
  const ago = (n) => addDays(today, -n);

  // ── Timeline ───────────────────────────────────────────────────────────────
  const timeline = [];
  const at = (date, fn) => timeline.push({ date, seq: timeline.length, fn });

  // ── Users & settings ───────────────────────────────────────────────────────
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

  const [TOR, MTL] = (await tx.query(
    `INSERT INTO warehouses (code, name, address, is_default) VALUES
       ('TOR', 'Toronto Distribution Centre', '250 Front St W, Toronto, ON M5V 3G5', true),
       ('MTL', 'Montreal Warehouse', '4500 Rue Hochelaga, Montréal, QC H1V 1C8', false)
     RETURNING id`,
  )).map((w) => w.id);

  // ── Master data ────────────────────────────────────────────────────────────
  await tx.query(`
    INSERT INTO customers (name, email, phone, address, industry, status, notes, created_at) VALUES
      ('Apex Retail Group',     'orders@apexretail.com',  '416-555-0101', '100 Bay St, Toronto, ON M5J 2T3',       'Retail',        'active',   'Key account. Net-30 terms.', now() - interval '300 days'),
      ('BlueSky Distributors',  'procurement@bluesky.ca', '905-555-0202', '50 Commerce Blvd, Mississauga, ON L4W', 'Distribution',  'active',   'Preferred shipping: Purolator.', now() - interval '290 days'),
      ('Cedar Point Wholesale', 'buying@cedarpoint.com',  '647-555-0303', '200 Industrial Rd, Brampton, ON L6T',   'Wholesale',     'active',   '', now() - interval '280 days'),
      ('Delta Supply Co.',      'orders@deltasupply.com', '416-555-0404', '75 King St W, Toronto, ON M5K 1A1',     'Supply Chain',  'active',   'Annual contract customer.', now() - interval '270 days'),
      ('Eastview Logistics',    'ops@eastview.ca',        '905-555-0505', '300 Airport Rd, Oakville, ON L6L',      'Logistics',     'active',   '', now() - interval '200 days'),
      ('Falcon Industries',     'purchase@falconind.com', '613-555-0606', '900 Merivale Rd, Ottawa, ON K2G',       'Manufacturing', 'active',   'Requires PO on all orders. Ship from Montreal.', now() - interval '190 days'),
      ('GridTech Solutions',    'supply@gridtech.io',     '780-555-0707', '10180 101 St NW, Edmonton, AB T5J',     'Technology',    'inactive', 'Account on hold.', now() - interval '150 days')`);

  await tx.query(`
    INSERT INTO suppliers (name, contact, email, phone, address, lead_time_days, payment_terms, status, notes, created_at) VALUES
      ('Global Parts Inc.',   'Mark Chen',  'mark@globalparts.com',       '416-555-1001', '500 Lakeshore Blvd, Toronto, ON M6K',  7,  'Net-30', 'active', 'Primary sensor supplier.', now() - interval '310 days'),
      ('TechSource Canada',   'Sarah Kim',  'sarah@techsource.ca',        '604-555-1002', '1200 W Georgia St, Vancouver, BC V6E', 14, 'Net-45', 'active', '', now() - interval '305 days'),
      ('Northern Components', 'David Roy',  'david@northcomp.ca',         '514-555-1003', '800 René-Lévesque, Montreal, QC H3B',  10, 'Net-30', 'active', 'Good pricing on hardware.', now() - interval '300 days'),
      ('Pacific Electronics', 'Amy Tanaka', 'amy@pacificelectronics.com', '778-555-1004', '1066 W Hastings, Vancouver, BC V6E',   21, 'Net-60', 'active', '', now() - interval '295 days')`);

  // Opening capital: the owner puts cash into the business.
  at(ago(250), () => postJournalEntry(tx, {
    date: ago(250), memo: 'Opening balance — owner capital contribution', sourceType: 'opening_balance',
    createdBy: admin.id,
    lines: [{ account: ACCOUNTS.CASH, debit: 75000 }, { account: ACCOUNTS.OWNERS_CAPITAL, credit: 75000 }],
  }));

  // Products: [sku, name, category, price, opening unit cost, opening stock (TOR), reorder point, reorder qty, supplier, description, barcode]
  const products = [
    ['ISM-001', 'Industrial Sensor Module', 'Electronics', 249.99, 110.00, 156, 20, 40, 1, 'High-precision industrial IoT sensor', '8901234567890'],
    ['WGU-002', 'Wireless Gateway Unit', 'Electronics', 599.99, 265.00, 11, 15, 20, 2, 'Industrial wireless communication gateway', '8901234567891'],
    ['PS-024', 'Power Supply 24V DC', 'Power', 89.99, 32.00, 322, 50, 100, 1, '24V regulated DC power supply 5A', '8901234567892'],
    ['MBK-010', 'Mounting Bracket Kit', 'Hardware', 34.99, 11.00, 52, 30, 60, 3, 'Universal DIN rail mounting bracket set', '8901234567893'],
    ['CPD-007', 'Control Panel Display 7"', 'Electronics', 399.99, 172.00, 93, 10, 20, 2, '7-inch industrial touchscreen HMI display', '8901234567894'],
    ['CA-002', 'Cable Assembly 2m', 'Cables', 19.99, 5.50, 610, 100, 200, 3, 'M12 4-pin sensor cable, 2 metre', '8901234567895'],
    ['RM-008', 'Relay Module 8-Channel', 'Electronics', 149.99, 58.00, 15, 20, 30, 1, '8-channel 24V relay control module', '8901234567896'],
    ['DR-035', 'DIN Rail 35mm 1m', 'Hardware', 14.99, 4.50, 380, 60, 120, 3, 'Steel 35mm symmetrical DIN mounting rail', '8901234567897'],
    ['ES-008', 'Ethernet Switch 8-Port', 'Networking', 189.99, 82.00, 42, 10, 20, 4, 'Industrial unmanaged 8-port PoE switch', '8901234567898'],
    ['SP-DIN', 'Surge Protector Panel', 'Power', 79.99, 28.00, 16, 15, 30, 1, 'DIN rail mounted surge protection device', '8901234567899'],
    ['TT-420', 'Temperature Transmitter', 'Sensors', 329.99, 145.00, 62, 10, 20, 1, '4-20mA temperature transmitter -40°C to 200°C', '8901234567900'],
    ['PS-010', 'Pressure Sensor 0-10bar', 'Sensors', 219.99, 95.00, 52, 10, 20, 2, 'Flush diaphragm pressure transmitter', '8901234567901'],
  ];
  const productIds = [];
  const price = {};
  // Product numbers are 1-based positions in the list above; ids are assigned in order.
  const P = (n) => productIds[n - 1];
  const lines = (items, priceOf = (n) => price[P(n)]) =>
    items.map(([n, qty, unitPrice]) => ({ productId: P(n), qty, unitPrice: unitPrice ?? priceOf(n) }));

  at(ago(245), async () => {
    for (const [sku, name, category, p, cost, openingStock, minStock, reorderQty, supplierId, description, barcode] of products) {
      const { id } = await createProduct(tx, {
        sku, name, category, price: p, cost, openingStock, warehouseId: TOR, minStock, reorderQty, supplierId, description, barcode,
      }, admin, { date: ago(245) });
      productIds.push(id);
      price[id] = p;
    }
  });

  // Stock the Montreal warehouse for Ottawa-area customers.
  const transfer = (date, n, qty, from, to, note) =>
    at(date, () => transferStock(tx, { productId: P(n), fromWarehouseId: from, toWarehouseId: to, qty, note }, admin, { date }));
  for (const [n, qty] of [[11, 25], [12, 15], [1, 20], [5, 15]]) transfer(ago(230), n, qty, TOR, MTL, 'Initial Montreal stocking');
  transfer(ago(60), 2, 6, TOR, MTL, 'Rebalance gateways for Falcon Industries');

  // ── Purchasing ─────────────────────────────────────────────────────────────
  // Unit costs differ from the opening costs on purpose, so average cost moves.
  // [supplier, warehouse, orderedDaysAgo, items [productNo, qty, unitCost], lifecycle, notes]
  const purchaseOrders = [
    [1, TOR, 200, [[1, 40, 112.00], [7, 10, 58.00]], { sent: 198, received: 190, paid: 160 }, 'Sensor restock'],
    [2, TOR, 150, [[2, 20, 270.00], [5, 15, 175.00]], { sent: 148, received: 135, paid: 105 }, 'Gateway reorder — supplier price increase'],
    [4, TOR, 95, [[9, 20, 84.00]], { sent: 94, received: 80 }, 'Switch order'],
    [3, MTL, 12, [[4, 75, 11.00], [8, 100, 4.50]], { sent: 10 }, 'Hardware restock to Montreal'],
    [1, TOR, 2, [[10, 25, 28.00], [7, 15, 58.00]], {}, ''],
  ];
  for (const [supplierId, warehouseId, orderedAgo, items, life, notes] of purchaseOrders) {
    const po = {};
    at(ago(orderedAgo), async () => {
      po.id = (await createPurchaseOrder(tx, {
        supplierId, warehouseId, notes,
        items: items.map(([n, qty, unitCost]) => ({ productId: P(n), qty, unitCost })),
      }, admin, { date: ago(orderedAgo) })).id;
    });
    if (life.sent) at(ago(life.sent), () => sendPurchaseOrder(tx, po.id, admin, { date: ago(life.sent) }));
    if (life.received) at(ago(life.received), () => receivePurchaseOrder(tx, po.id, admin, { date: ago(life.received) }));
    if (life.paid) {
      at(ago(life.paid), async () => {
        const { total } = await tx.one('SELECT total FROM purchase_order_totals WHERE purchase_order_id = $1', [po.id]);
        await recordSupplierPayment(tx, po.id, { amount: total, date: ago(life.paid), method: 'bank_transfer', reference: `EFT-${po.id}` }, admin);
      });
    }
  }

  // ── Sales ──────────────────────────────────────────────────────────────────
  // stage: how far through draft → confirmed → shipped → invoiced the order got.
  // pay: 'full' | 'partial' | undefined (unpaid).
  // quote: the order came from an accepted quote (optionally revised once).
  const salesOrders = [
    { c: 1, ago: 225, items: [[5, 15], [1, 10]], stage: 'invoiced', pay: 'full', notes: 'Q3 bulk order' },
    { c: 4, ago: 210, items: [[5, 10], [2, 5]], stage: 'invoiced', pay: 'full', quote: {} },
    { c: 2, ago: 196, items: [[1, 8], [3, 12]], stage: 'invoiced', pay: 'full' },
    { c: 3, ago: 182, items: [[2, 3], [6, 50]], stage: 'invoiced', pay: 'full', notes: 'Urgent delivery' },
    { c: 6, ago: 170, items: [[11, 10], [12, 8]], stage: 'invoiced', pay: 'full', wh: MTL, notes: 'Requires BOL' },
    { c: 1, ago: 158, items: [[1, 10], [5, 3]], stage: 'invoiced', pay: 'full', notes: 'Q4 order' },
    { c: 5, ago: 140, items: [[9, 10], [3, 20]], stage: 'invoiced', pay: 'full' },
    {
      c: 4, ago: 128, items: [[2, 6], [7, 10]], stage: 'invoiced', pay: 'full',
      quote: { revised: { items: [[2, 6], [7, 10, 139.99]], note: 'Volume discount on relay modules' } },
    },
    { c: 2, ago: 115, items: [[3, 25], [8, 60], [4, 40]], stage: 'invoiced', pay: 'full' },
    { c: 6, ago: 100, items: [[11, 6], [1, 12]], stage: 'invoiced', pay: 'full', wh: MTL },
    { c: 3, ago: 88, items: [[5, 8], [6, 80]], stage: 'invoiced', pay: 'full' },
    { c: 1, ago: 74, items: [[2, 4], [9, 6], [10, 10]], stage: 'invoiced', notes: 'Follow-up sent' },
    { c: 4, ago: 62, items: [[5, 12], [12, 6]], stage: 'invoiced' },
    { c: 5, ago: 50, items: [[7, 8], [3, 15]], stage: 'invoiced', pay: 'partial' },
    { c: 2, ago: 40, items: [[1, 6], [11, 4]], stage: 'invoiced', pay: 'full' },
    { c: 6, ago: 30, items: [[2, 5], [5, 5]], stage: 'invoiced', wh: MTL, quote: {} },
    { c: 3, ago: 20, items: [[12, 10], [9, 4]], stage: 'invoiced' },
    { c: 1, ago: 9, items: [[1, 5], [3, 10]], stage: 'shipped' },
    { c: 5, ago: 7, items: [[9, 8], [3, 10]], stage: 'shipped', notes: 'Deliver to dock 4' },
    { c: 2, ago: 5, items: [[3, 20]], stage: 'confirmed' },
    { c: 3, ago: 3, items: [[7, 6]], stage: 'confirmed' },
    { c: 1, ago: 1, items: [[11, 5], [12, 6]], stage: 'draft', notes: 'Pending approval' },
  ];
  const STAGES = ['draft', 'confirmed', 'shipped', 'invoiced'];
  salesOrders.forEach((o, i) => {
    const author = users[i % users.length];
    const so = {};
    const reached = STAGES.indexOf(o.stage);

    if (o.quote) {
      // Quote-to-cash: quote → send → (revise → send) → accept → convert.
      const q = {};
      const N = o.ago;
      at(ago(N + 10), async () => {
        q.id = (await createQuote(tx, { customerId: o.c, validUntil: ago(N - 20), notes: 'Pricing per annual agreement.', items: lines(o.items) }, author, { date: ago(N + 10) })).id;
      });
      at(ago(N + 9), () => sendQuote(tx, q.id, author, { date: ago(N + 9) }));
      if (o.quote.revised) {
        at(ago(N + 5), async () => {
          await reviseQuote(tx, q.id, { changeNote: o.quote.revised.note, validUntil: ago(N - 25) }, author, { date: ago(N + 5) });
          await updateQuoteDraft(tx, q.id, { validUntil: ago(N - 25), notes: 'Pricing per annual agreement.', items: lines(o.quote.revised.items) }, author, { date: ago(N + 5) });
          await sendQuote(tx, q.id, author, { date: ago(N + 5) });
        });
      }
      at(ago(N + 2), () => acceptQuote(tx, q.id, { note: 'Accepted by email' }, author, { date: ago(N + 2) }));
      at(ago(N), async () => {
        so.id = (await convertQuote(tx, q.id, { warehouseId: o.wh ?? TOR }, author, { date: ago(N) })).id;
      });
    } else {
      at(ago(o.ago), async () => {
        so.id = (await createSalesOrder(tx, { customerId: o.c, warehouseId: o.wh ?? TOR, notes: o.notes ?? '', items: lines(o.items) }, author, { date: ago(o.ago) })).id;
      });
      if (reached >= 1) at(ago(o.ago - 1), () => confirmSalesOrder(tx, so.id, author, { date: ago(o.ago - 1) }));
    }

    if (reached >= 2) at(ago(Math.max(o.ago - 3, 0)), () => shipSalesOrder(tx, so.id, author, { date: ago(Math.max(o.ago - 3, 0)) }));
    if (reached >= 3) {
      const inv = {};
      at(ago(o.ago - 4), async () => {
        Object.assign(inv, await invoiceSalesOrder(tx, so.id, admin, { date: ago(o.ago - 4) }));
      });
      if (o.pay === 'full') {
        at(ago(o.ago - 25), () => recordCustomerPayment(tx, inv.id, { amount: inv.total, date: ago(o.ago - 25), method: 'bank_transfer', reference: `RCPT-${inv.id}` }, author));
      } else if (o.pay === 'partial') {
        at(ago(o.ago - 24), () => recordCustomerPayment(tx, inv.id, { amount: 1000, date: ago(o.ago - 24), method: 'cheque', reference: 'CHQ-20418' }, author));
      }
    }
  });

  // ── Open quotes in every state ─────────────────────────────────────────────
  const quote = (spec) => {
    const q = {};
    const author = users[spec.author ?? 1];
    at(ago(spec.created), async () => {
      q.id = (await createQuote(tx, { customerId: spec.c, validUntil: ago(spec.validAgo), notes: spec.notes ?? '', items: lines(spec.items) }, author, { date: ago(spec.created) })).id;
    });
    if (spec.sent) at(ago(spec.sent), () => sendQuote(tx, q.id, author, { date: ago(spec.sent) }));
    if (spec.revise) {
      at(ago(spec.revise.on), async () => {
        const opts = { date: ago(spec.revise.on) };
        await reviseQuote(tx, q.id, { changeNote: spec.revise.note, validUntil: ago(spec.revise.validAgo) }, author, opts);
        await updateQuoteDraft(tx, q.id, { validUntil: ago(spec.revise.validAgo), notes: spec.notes ?? '', items: lines(spec.revise.items) }, author, opts);
        await sendQuote(tx, q.id, author, opts);
      });
    }
    if (spec.accepted) at(ago(spec.accepted.on), () => acceptQuote(tx, q.id, { note: spec.accepted.note }, author, { date: ago(spec.accepted.on) }));
    if (spec.declined) at(ago(spec.declined.on), () => declineQuote(tx, q.id, { note: spec.declined.note }, author, { date: ago(spec.declined.on) }));
  };
  quote({ c: 4, created: 62, sent: 60, validAgo: 30, items: [[9, 30], [6, 300]], declined: { on: 50, note: 'Went with a competitor on price.' } });
  quote({ c: 5, created: 46, sent: 45, validAgo: 15, items: [[1, 20]], notes: 'Pilot deployment, 20 sites.' }); // expired
  quote({
    c: 6, created: 21, sent: 20, validAgo: -10, items: [[11, 12], [12, 12]], notes: 'Plant 2 instrumentation.',
    revise: { on: 12, validAgo: -19, note: 'Added surge protection per site survey', items: [[11, 12], [12, 12], [10, 6]] },
  });
  quote({ c: 1, created: 12, sent: 10, validAgo: -20, items: [[11, 8], [12, 4]], accepted: { on: 3, note: 'Approved by email — customer PO #A-7781' } });
  quote({ c: 3, created: 6, sent: 5, validAgo: -25, items: [[9, 10], [6, 200]], notes: 'Includes cabling for 10 cabinets.' });
  quote({ c: 2, created: 2, validAgo: -28, items: [[3, 50], [8, 100]], author: 2 }); // draft

  // ── Operating expenses (manual journal entries, paid from cash) ───────────
  const acct = Object.fromEntries((await tx.query('SELECT code, id FROM accounts')).map((a) => [a.code, a.id]));
  const monthStarts = await tx.query(
    `SELECT to_char(m, 'YYYY-MM-DD') AS d, to_char(m, 'FMMonth YYYY') AS label
       FROM generate_series(date_trunc('month', CURRENT_DATE) - interval '7 months', date_trunc('month', CURRENT_DATE), interval '1 month') m`,
  );
  const expenses = [
    [0, '6000', 1500, 'Office & warehouse lease'],
    [9, '6200', 240, 'Hydro & internet'],
    [24, '6100', 2400, 'Payroll'],
  ];
  for (const { d, label } of monthStarts) {
    for (const [offset, code, amount, what] of expenses) {
      const date = addDays(d, offset);
      if (date > today) continue;
      at(date, () => postJournalEntry(tx, {
        date, memo: `${what} — ${label}`, sourceType: 'manual', createdBy: admin.id,
        lines: [{ accountId: acct[code], debit: amount }, { accountId: acct[ACCOUNTS.CASH], credit: amount }],
      }));
    }
  }

  // ── Replay in date order (ties keep the order they were added) ────────────
  timeline.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
  for (const event of timeline) {
    await event.fn();
  }
}

// Run directly: `npm run seed` (applies migrations first).
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await migrate();
    await withTransaction((tx) => seedDemoData(tx));
    console.log('Demo data seeded. Log in with admin@nexcore.io / admin123');
  } catch (err) {
    console.error('Seeding failed:', err.message, err.details ? JSON.stringify(err.details) : '');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
