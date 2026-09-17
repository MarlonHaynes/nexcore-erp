# NexCore ERP

> A full-stack Enterprise Resource Planning system: React + Vite + Tailwind front end, Node.js/Express REST API, PostgreSQL with a database-enforced double-entry general ledger, and server-generated PDF documents.

**Live Demo:** coming soon (Phase 6)  
**Demo Login:** `admin@nexcore.io` / `admin123`

---

## Overview

NexCore ERP runs the order-to-cash and procure-to-pay cycles for an industrial supply company. Every sale, receipt and payment updates stock and posts a balanced journal entry, and the financial reports are generated from that ledger.

The API server, database schema and accounting design are documented in [`server/README.md`](../server/README.md).

---

## Modules

| Module | Features |
|---|---|
| **Dashboard** | Ledger-driven KPIs, quote pipeline, revenue vs expenses trend, order status, top customers, reorder alerts, recent orders |
| **Inventory** | Products with per-warehouse stock and weighted-average cost; movement history with running balances; warehouse transfers; admin adjustments that post to the ledger; reorder alerts on projected stock → draft POs; warehouse management |
| **Quotes** | Versioned quotes (sent versions are locked; revisions show what changed), send / accept / decline / revise, expiry, convert to a confirmed sales order, quote PDF for any version |
| **Sales Orders** | Draft → Confirmed → Shipped → Invoiced from a chosen warehouse; shipping checks warehouse stock and posts COGS at average cost; invoicing posts AR, revenue and HST; packing slip + invoice PDFs |
| **Purchasing** | Draft → Sent → Received into a chosen warehouse; receiving adds stock at actual cost and posts inventory/payables; purchase order PDF |
| **Customers / Suppliers** | CRUD, order history, lifetime value, outstanding balance, spend |
| **Finance** | Invoices with partial payments, supplier payables, journal entries with debit/credit lines, expenses and reversals (admin) |
| **Reports** | Profit & Loss, Trial Balance, AR Aging (reconciled to the GL), inventory valuation (reconciled to the GL), charts |
| **Settings** | Company details used on PDFs, tax rate, payment terms, demo data reset (admin) |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Front end | React 19, Vite 8, Tailwind CSS 3, React Router 7, Recharts, Lucide |
| HTTP client | Axios (same-origin `/api`, cookie session) |
| API | Node.js 22, Express 5, zod validation |
| Database | PostgreSQL (local or Supabase), plain SQL migrations |
| Auth | bcrypt password hashes, JWT in an httpOnly cookie, admin/staff roles |
| Documents | PDFKit |

---

## Client structure

```
client/src/
├── lib/api.js             # Axios instance, error helpers, PDF opener
├── hooks/useApi.js        # Load data from the API with loading/error/reload
├── context/
│   ├── AuthContext.jsx    # Session from /api/auth/me, login/logout, isAdmin
│   └── ToastContext.jsx   # Global toast notifications
├── utils/format.js        # Currency/date formatting, status colours, workflows
├── components/
│   ├── layout/Layout.jsx  # Sidebar navigation
│   └── ui/                # Design system + line items editor
└── pages/                 # One file per module
```

---

## Getting Started

### Prerequisites
- Node.js 22.12+ (the client alone needs 20.19+ or 22.13+)
- PostgreSQL 14+ running locally, or a Supabase project

### Local development

```bash
# Terminal 1 — API (see server/README.md for .env setup)
cd server
npm install
cp .env.example .env      # set DATABASE_URL and JWT_SECRET
npm run seed              # create tables + demo data
npm run dev               # http://localhost:4000

# Terminal 2 — client
cd client
npm install
npm run dev               # http://localhost:5173 (proxies /api to :4000)
```

### Production build

```bash
cd client && npm run build   # output: dist/
```

---

## Demo Credentials

| Role | Email | Password | Can |
|---|---|---|---|
| Admin | admin@nexcore.io | admin123 | Everything |
| Staff | jane@nexcore.io | staff123 | Sell, buy, receive, record customer payments |
| Staff | carlos@nexcore.io | staff123 | Same as above |

## Demo Data

`npm run seed` (or **Settings → Reset Demo Data**) replays about eight months of activity in date order, relative to today: two warehouses (Toronto, Montreal) and transfers between them, purchases at varying costs, quotes in every state (including a revised one), 22 sales orders at every stage (three converted from quotes), paid, partial and overdue invoices, supplier payments, and monthly rent, payroll and utilities.

---

## Roadmap

- Deployment (Railway API + Vercel client)
- Automated tests for accounting logic and endpoints

---

## Author

Built by Marlon Haynes — Software Engineering Technology student at Centennial College.

- GitHub: [github.com/marlon](https://github.com)
- LinkedIn: [linkedin.com/in/marlon](https://linkedin.com)
