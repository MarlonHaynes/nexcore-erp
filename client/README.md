# NexCore ERP

> A full-featured Enterprise Resource Planning system built with React, Vite, and Tailwind CSS. Designed as a portfolio project demonstrating enterprise-grade UI/UX, business logic, and system design.

**Live Demo:** [....................](#deployment)  
**Demo Login:** `admin@nexcore.io` / `admin123`

---

## Overview

NexCore ERP is a complete business management system for an industrial supply company. It handles the full order-to-cash and procure-to-pay cycles, with real-time inventory management, financial tracking, and business intelligence.

All data is persisted to `localStorage` — no backend required. The architecture is designed to be migrated to a real API (Node/Express + PostgreSQL) as a natural next step.

---

## Modules

| Module | Features |
|---|---|
| **Dashboard** | KPI cards, revenue/expense area chart, order status pie, top customers bar chart, low stock alerts, recent orders |
| **Inventory** | Full CRUD, SKU validation, margin calculator, category filter, low stock filter, supplier linking |
| **Sales Orders** | Create orders with line items, status workflow (Draft → Confirmed → Shipped → Invoiced), auto-invoice generation |
| **Purchasing** | PO creation, status workflow (Draft → Sent → Received), auto stock update on receive, GL expense entry |
| **Customers** | Full CRUD, order history, lifetime value, outstanding balance, industry tracking |
| **Suppliers** | Full CRUD, lead time, payment terms, PO history, total spend |
| **Finance** | Invoice AR management, mark-paid workflow, overdue detection, General Ledger with full transaction history |
| **Reports** | Monthly P&L trend, top customers, expense breakdown, inventory valuation by category, order status distribution |
| **Settings** | Company info, currency, tax rate, payment terms, notification toggles, data reset |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 19 + Vite 8 |
| Styling | Tailwind CSS v3 |
| Routing | React Router v7 |
| Charts | Recharts |
| Icons | Lucide React |
| Data | localStorage (simulated relational DB) |
| Deployment | Vercel |

---

## Architecture

```
client/src/
├── services/
│   └── db.js              # Full data layer — all CRUD, business logic, seed data
├── utils/
│   └── format.js          # fmtCurrency, fmtDate, status color maps, workflow constants
├── context/
│   ├── AuthContext.jsx    # Session management (login/logout)
│   └── ToastContext.jsx   # Global toast notification system
├── components/
│   ├── layout/
│   │   └── Layout.jsx     # Sidebar navigation, protected route wrapper
│   └── ui/
│       ├── index.jsx      # Design system: Badge, Button, Input, Select, Modal, Confirm,
│       │                  #   EmptyState, Spinner, StatCard, PageHeader, SearchBar,
│       │                  #   FilterPill, Table, Card, CardHeader, Tabs
│       └── LineItems.jsx  # Reusable line items editor (sales + purchasing)
└── pages/
    ├── Login.jsx
    ├── Dashboard.jsx
    ├── Inventory.jsx
    ├── SalesOrders.jsx
    ├── Purchasing.jsx
    ├── Customers.jsx
    ├── Suppliers.jsx
    ├── Finance.jsx
    ├── Reports.jsx
    └── Settings.jsx
```

### Data Model

```
Users ──< Sessions
Customers ──< SalesOrders ──< OrderItems >── Products
Suppliers ──< PurchaseOrders ──< POItems >── Products
SalesOrders ──< Invoices ──< Transactions
PurchaseOrders ──> Transactions
```

### Business Logic

- **Sales Order → Invoice:** Advancing a SO to `invoiced` automatically creates an Invoice record and a GL income transaction
- **PO → Inventory:** Marking a PO as `received` automatically increases stock for each line item and records a GL expense
- **Overdue Detection:** `invoicesService.checkOverdue()` runs on Dashboard and Finance page load and auto-flags unpaid invoices past due date
- **Low Stock Alerts:** Any product at or below `minStock` triggers dashboard alerts and inventory badges

---

## Getting Started

### Prerequisites
- Node.js 20.19+ or 22.13+ (required by Vite 8 and ESLint 10)
- npm

### Local Development

```bash
cd nexcore-erp/client
npm install
npm run dev
# → http://localhost:5173
```

### Production Build

```bash
npm run build
# Output: dist/
```

---

## Deployment

### Vercel (Recommended — Free)

1. Push the `nexcore-erp/` folder to a GitHub repo
2. Go to [vercel.com](https://vercel.com) → **New Project** → Import your repo
3. Set **Root Directory** to `client`
4. Framework: **Vite** (auto-detected)
5. Click **Deploy**

No environment variables needed. `vercel.json` handles SPA routing automatically.

### Manual / Other Hosts

```bash
npm run build
# Deploy the contents of dist/ to any static host
# (Netlify, GitHub Pages, Cloudflare Pages, S3 + CloudFront)
```

---

## Demo Credentials

| Role | Email | Password |
|---|---|---|
| Admin | admin@nexcore.io | admin123 |
| Staff | jane@nexcore.io | staff123 |
| Staff | carlos@nexcore.io | staff123 |

---

## Seed Data

The app auto-seeds on first load with:
- 7 customers, 4 suppliers, 12 products across 5 categories
- 10 sales orders (various statuses), 5 purchase orders
- 5 invoices (mix of paid/unpaid/overdue)
- 12 GL transactions (income + expenses)

Reset anytime under **Settings → Data Management → Reset Demo Data**.

---

## Roadmap

### Backend Migration (Next Phase)
- Replace `localStorage` with REST API (Node.js + Express)
- PostgreSQL database (Neon or Supabase — free tier)
- JWT authentication
- Deploy API to Vercel Serverless Functions

### Features
- PDF invoice generation
- CSV export for reports
- Email notifications (SendGrid)
- Multi-currency support
- Role-based access control (admin vs staff views)
- Audit log

---

## Design Decisions

**Why localStorage?** Allows zero-config demo deployment. The data layer (`db.js`) is fully abstracted — swapping to API calls requires only changing the service functions, not any component code.

**Why no TypeScript?** Scope decision for portfolio speed. The service layer uses JSDoc-style patterns that make migration straightforward.

**Why Recharts?** Lightweight, composable, and works well with Tailwind dark themes. No global chart config needed.

---

## Author

Built by Marlon Haynes — Software Engineering Technology student at Centennial College.

- GitHub: [github.com/marlon](https://github.com)
- LinkedIn: [linkedin.com/in/marlon](https://linkedin.com)
