# NexCore ERP — API server

Node.js + Express 5 REST API over PostgreSQL, with a double-entry general ledger
enforced by the database and server-generated PDF documents.

## Run it locally

Requires Node 22.12+ and PostgreSQL 14+ (local install or Supabase).

```bash
# 1. Create a database (local Postgres)
createdb -U postgres nexcore

# 2. Configure
cp .env.example .env        # then set DATABASE_URL and JWT_SECRET

# 3. Install, create tables, load demo data
npm install
npm run seed                # runs migrations, then seeds ~8 months of activity

# 4. Start the API (restarts on file changes)
npm run dev                 # http://localhost:4000/api/health
```

Then start the client in another terminal (`cd client && npm run dev`) and open
http://localhost:5173. Vite proxies `/api` to this server.

| Script | What it does |
|---|---|
| `npm run dev` | API with auto-restart; applies pending migrations on boot |
| `npm run migrate` | Apply new files in `src/migrations/` |
| `npm run seed` | Migrate, then **replace all data** with the demo dataset |
| `npm run db:reset` | Drop the schema, re-migrate, re-seed (refuses in production) |

Demo users: `admin@nexcore.io` / `admin123` (admin), `jane@nexcore.io` / `staff123` (staff).

## Layout

```
src/
├── index.js            starts the server (migrates first)
├── app.js              builds the Express app (importable by tests)
├── config.js           validates environment variables at startup
├── db/                 pool + transaction helper, migration runner, seed
├── migrations/         001 core · 002 general ledger · 003 views · 004 quotes · 005 inventory depth
├── middleware/         auth (JWT cookie, roles) · error handler
├── routes/             HTTP layer: validation (zod) + calling services
├── services/           business rules: quotes, order lifecycles, inventory costing,
│                       payments, ledger posting, reports
└── pdf/                quote, invoice, purchase order, packing slip (PDFKit)
```

Simple CRUD (customers, suppliers) runs SQL directly in the route. Anything
with side effects or more than one write lives in `services/` and runs inside
a transaction.

## Accounting model

| Business event | Journal entry |
|---|---|
| Purchase order received | Dr 1300 Inventory · Cr 2000 Accounts Payable (at the PO's actual cost) |
| Sales order shipped | Dr 5000 Cost of Goods Sold · Cr 1300 Inventory (at weighted-average cost) |
| Stock transfer between warehouses | *nothing* — value is unchanged |
| Sales order invoiced | Dr 1200 Accounts Receivable · Cr 4000 Revenue · Cr 2100 HST Payable |
| Customer payment | Dr 1000 Cash · Cr 1200 Accounts Receivable |
| Supplier payment | Dr 2000 Accounts Payable · Cr 1000 Cash |
| Stock adjustment (admin) | Dr/Cr 1300 Inventory · Cr/Dr 5100 Inventory Adjustments |
| Expense (admin, manual) | Dr 6xxx expense · Cr 1000 Cash or 2000 AP |

Accrual basis, perpetual inventory. Reports (trial balance, P&L, AR aging) read
the ledger, and AR aging and inventory valuation reconcile themselves against
their GL control accounts (1200, 1300).

## Quote-to-cash

```
Quote (draft v1) ──send──▶ sent ──accept──▶ accepted ──convert──▶ confirmed sales order ──ship──▶ invoice
                            │  ▲                                    (one transaction)
                    decline │  │ revise → draft v2 (copy of v1, edit, send again)
                            ▼  │
                         declined / expired (sent + past valid-until, derived)
```

Staff record the customer's decision (with a note such as the customer's PO
number); there is no public acceptance page.

## Inventory costing (weighted average)

Each product stores `inventory_value` (the cost of all units on hand across all
warehouses). Average cost = value ÷ units.

| Event | Units | Value |
|---|---|---|
| Receipt of 20 @ $270 | +20 in the PO's warehouse | + $5,400.00 (actual cost) |
| Shipment of 6 of 23 units | −6 from the order's warehouse | − round(value × 6/23, 2) |
| Shipment of the **last** units | → 0 | − *all remaining value* (no residue) |
| Transfer TOR → MTL | −n / +n | unchanged |

Because value only changes through these operations, and each posts exactly
the value it moved, **GL 1300 Inventory always equals SUM(products.inventory_value)**
— the inventory report shows this reconciliation live.

Reorder planning uses **projected** stock = on hand − committed (confirmed,
unshipped orders) + on order (sent, unreceived POs). Selected alerts become
draft POs, one per preferred supplier.

## Design decisions (and why)

**Plain SQL instead of an ORM.** The important rules — balanced entries,
immutable ledger, non-negative stock — are database constraints and triggers,
which ORMs don't model well. Every query is visible and explainable.

**Money is `NUMERIC(14,2)`, arithmetic happens in SQL.** Floating point can't
represent 0.10 exactly. JavaScript only transports and displays amounts.

**Balance is enforced by a deferred constraint trigger.** Lines are inserted
one at a time, so an entry is briefly unbalanced mid-transaction. A
`DEFERRABLE INITIALLY DEFERRED` trigger checks at `COMMIT`; if debits ≠
credits the entire transaction — including the invoice that caused it — rolls back.

**Ledger rows are immutable.** `UPDATE`/`DELETE` on journal tables raise an
error. Corrections are reversing entries, preserving the audit trail.

**Each document posts at most once.** A partial unique index on
`(source_type, source_id)` makes double-posting impossible, even under a race.

**Row locks on state transitions.** "Ship" and "receive" start with
`SELECT … FOR UPDATE`, so two simultaneous clicks produce one shipment and one
`409 Conflict`. Product rows are locked in id order to avoid deadlocks.

**Derived, not stored, statuses.** Invoice balance and `overdue` come from a
view, so they can never go stale.

**JWT in an httpOnly, SameSite=Lax cookie.** JavaScript can't read the token
(XSS can't steal it), and browsers don't send it on cross-site POSTs (CSRF).
The client reaches the API on the same origin via a proxy, so the cookie is
first-party. The user is re-read from the database on each request so role
changes and deletions apply immediately.

**Authorization is on the server.** Staff can sell, buy and record customer
receipts; deletes, stock adjustments, supplier payments, manual journal
entries and settings are admin-only. The UI hides those controls, but the API
is what enforces it.

**The seed replays business activity through the services — in date order** —
instead of inserting ledger rows, so the demo books and average costs are
produced by the real business logic. Date order matters: a shipment's cost
depends on the receipts that came before it.

**Sent quote versions are immutable.** A trigger rejects changes to a version
once it was sent; revising creates the next version. The quote PDF can render
any version, so "what did we actually offer on May 7?" always has an answer.

**Derived "expired", judged by the action's date.** Expiry isn't stored (like
`overdue`), and lifecycle checks compare against the date of the action, so a
backdated acceptance is judged by the validity that applied at the time.

**One quote → one order, enforced twice.** Conversion locks the quote row, and
`quotes.sales_order_id` is UNIQUE, so a double-click race yields one order and
one `409`.

**Company-wide average cost, not per warehouse.** Moving stock between
warehouses then never changes its value or posts a journal entry. Per-warehouse
value on reports is an allocation (units × average).

**Stock is never edited directly.** Products no longer have an editable
quantity: stock changes only through receipts, shipments, transfers and
admin adjustments (with a required reason), each leaving a movement record
with the value it moved. The product's movement history shows running
quantity and value balances (SQL window functions).

**Existing databases are upgraded in place.** Migration 005 moves stock into
the default warehouse and rebuilds each product's value from its movement
history — which reproduces exactly what the ledger was posted with. Anything
that can't be attributed (e.g. value stranded on sold-out products) is posted
as one clearly-labelled revaluation entry, so GL and subledger agree from then on.

## Known limitations

- Average cost is company-wide; landed costs (freight, duty) are not added to
  inventory value.
- No partial shipments or partial receipts; no stock reservations (committed
  stock is only used for reorder planning).
- Tax is a single rate from Settings (HST); tax on a quote is an estimate.
- Lists return all rows (fine for demo volumes; would need pagination at scale).
