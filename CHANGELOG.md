# Changelog

Each entry corresponds to one commit. The heading is the commit subject; the
body below it is the commit message body.

---

## feat: Express + Postgres backend, double-entry ledger, and PDF documents

Replaces the browser-only localStorage data layer with a real API and
database, makes the general ledger genuinely double-entry, and adds
server-generated business documents. (Phases 1–3, delivered together.)

**Backend (server/)**
- Node 22 + Express 5 REST API with zod request validation and a central
  error handler that maps Postgres constraint errors to 400/409/422 responses.
- PostgreSQL schema as numbered SQL migrations with a small runner
  (tracked in `schema_migrations`, one transaction per file, advisory lock).
  Migrations run automatically on server start.
- Tables: users, settings, customers, suppliers, products, stock_movements,
  sales orders + items, purchase orders + items, invoices, payments,
  accounts, journal entries + lines. Money is NUMERIC(14,2); line totals are
  generated columns; stock cannot go negative (CHECK).
- Explicit state-transition endpoints (confirm / ship / invoice, send /
  receive) that lock the row with SELECT … FOR UPDATE, so concurrent requests
  cannot double-ship or double-receive.
- Shipping now checks and reduces stock (previously sales never reduced
  inventory) and returns a 409 listing short SKUs.
- Auth: bcrypt password hashes, JWT in an httpOnly SameSite=Lax cookie,
  login rate limiting, constant-time response for unknown emails.
  Roles enforced server-side: deletes, stock adjustments, supplier payments,
  manual journal entries and settings are admin-only.

**Accounting**
- Chart of accounts and journal entries/lines. A deferred constraint trigger
  rejects any entry whose debits ≠ credits (or with fewer than two lines) at
  COMMIT; triggers make posted ledger rows immutable (corrections are
  reversing entries); a partial unique index stops a document posting twice.
- Automatic postings: PO receipt (Dr Inventory / Cr AP), shipment
  (Dr COGS / Cr Inventory), invoice (Dr AR / Cr Revenue, Cr HST Payable),
  customer payment (Dr Cash / Cr AR), supplier payment (Dr AP / Cr Cash),
  stock adjustments, admin expenses and reversals.
- Invoice balance and overdue status are derived in a view (no stale flags);
  partial payments supported with overpayment checks.
- Reports from the ledger: Trial Balance, Profit & Loss, AR Aging (as of any
  date, reconciled against GL 1200), inventory valuation (reconciled against
  GL 1300), monthly trend and dashboard KPIs.
- Demo seed replays ~8 months of activity through the real services, dated
  relative to today.

**PDF documents**
- PDFKit invoice (tax breakdown, payments, PAID/OVERDUE stamp), purchase
  order (vendor/ship-to, signature line) and packing slip (no prices, check
  boxes), with company details from Settings, vector logo, multi-page tables
  with repeated headers and "Page X of Y" footers. Streamed, auth-protected.

**Client**
- `src/services/db.js` removed. Axios instance + `useApi` hook load data from
  `/api`; Vite proxies `/api` to the server so the session cookie is
  first-party.
- AuthContext restores the session from `/api/auth/me`; 401s sign the user out.
- Pages rewritten against the API; Finance gains payments, payables and a
  journal view; Reports gains P&L, Trial Balance and AR Aging tabs; admin-only
  controls hidden for staff. Lint now reports 0 errors and 0 warnings.

**Verified**
- Ledger constraints tested directly in SQL (unbalanced, single-line, empty,
  double-sided, UPDATE and DELETE all rejected).
- API: roles (403), validation (400), conflicts (409), overpayment (422),
  duplicate reversal, insufficient stock, and a concurrent double-ship
  (one 200, one 409, one posting). Trial balance balanced and AR/inventory
  reconciled to the GL before and after.
- PDFs rendered and inspected, including a 45-line, 3-page purchase order.
- Browser: all pages, session survives refresh, payment and shipment through
  the UI, staff view, no console errors. Client lint and build pass.

**Known limitations**
- COGS uses current product cost, not weighted average (Phase 5).
- Supabase connection is configured but was not exercised in development
  (developed against local PostgreSQL 17).
- `client/vercel.json` does not yet proxy `/api` for production (Phase 6).
