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
├── migrations/         001 core schema · 002 general ledger · 003 views
├── middleware/         auth (JWT cookie, roles) · error handler
├── routes/             HTTP layer: validation (zod) + calling services
├── services/           business rules: order lifecycles, payments, ledger posting, reports
└── pdf/                invoice, purchase order, packing slip (PDFKit)
```

Simple CRUD (customers, suppliers) runs SQL directly in the route. Anything
with side effects or more than one write lives in `services/` and runs inside
a transaction.

## Accounting model

| Business event | Journal entry |
|---|---|
| Purchase order received | Dr 1300 Inventory · Cr 2000 Accounts Payable |
| Sales order shipped | Dr 5000 Cost of Goods Sold · Cr 1300 Inventory |
| Sales order invoiced | Dr 1200 Accounts Receivable · Cr 4000 Revenue · Cr 2100 HST Payable |
| Customer payment | Dr 1000 Cash · Cr 1200 Accounts Receivable |
| Supplier payment | Dr 2000 Accounts Payable · Cr 1000 Cash |
| Stock adjustment (admin) | Dr/Cr 1300 Inventory · Cr/Dr 5100 Inventory Adjustments |
| Expense (admin, manual) | Dr 6xxx expense · Cr 1000 Cash or 2000 AP |

Accrual basis, perpetual inventory. Reports (trial balance, P&L, AR aging) read
the ledger, and AR aging and inventory valuation reconcile themselves against
their GL control accounts (1200, 1300).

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

**The seed replays business activity through the services** instead of
inserting ledger rows, so the demo books are produced by the real posting code.

## Known limitations

- COGS uses the product's current cost, not weighted-average cost, so the
  Inventory account can drift from `qty × cost` if a PO's unit cost differs
  from the product cost (weighted-average costing is Phase 5).
- One warehouse; no partial shipments or partial receipts.
- Tax is a single rate from Settings (HST).
- Lists return all rows (fine for demo volumes; would need pagination at scale).
