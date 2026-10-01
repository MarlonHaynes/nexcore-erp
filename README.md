# NexCore ERP

A full-stack Enterprise Resource Planning (ERP) system for small-to-mid market manufacturers, with integrated CRM, inventory management, purchasing, sales, payroll, and Canadian tax compliance.

**Status**: Capstone project for COMP-313 (Development Project) — Winter 2027

---

## Features

### Core Modules

- **Customer Relationship Management (CRM)**
  - Customer profiles with contact history
  - Quote-to-cash pipeline: drafts → negotiation → acceptance → sales order conversion
  - Sales order tracking and fulfillment

- **Inventory Management**
  - Multi-warehouse inventory with weighted-average costing
  - Real-time stock level tracking
  - Reorder point planning and stock movement history
  - Automated stock adjustments and transfers

- **Purchasing & Supplier Management**
  - Supplier database and relationship tracking
  - Purchase order creation and lifecycle management
  - Supplier performance analytics

- **Sales Order Processing**
  - Quote versioning with full negotiation history
  - Automatic sales order generation from accepted quotes
  - PDF generation with signature blocks and tax estimates
  - Order fulfillment tracking

- **Financial Management**
  - Bank reconciliation module
  - Multi-currency support
  - Invoice and payment tracking
  - Canadian HST/GST tax engine

- **Payroll Integration**
  - Employee payroll processing
  - Deduction and benefit management
  - Canadian tax compliance

- **Reporting & Analytics**
  - Quote pipeline KPIs and win rate analysis
  - Sales performance metrics
  - Inventory variance reports
  - Custom report builder

---

## Tech Stack

### Frontend
- **React 19** with Vite for fast development and optimized builds
- **React Router 7** for client-side navigation
- **Tailwind CSS** for responsive, utility-first styling
- **Lucide React** for consistent icon system
- **Recharts** for data visualization
- **Axios** for HTTP API communication
- **date-fns** for date manipulation and formatting
- Node.js `^20.19.0 || >=22.13.0`

### Backend
- **Node.js** `>=22.12.0`
- **Express 5** for REST API server
- **PostgreSQL** for relational data storage
- **Helmet** for HTTP security headers
- **bcryptjs** for password hashing
- **JWT** for authentication tokens
- **Zod** for runtime schema validation
- **PDFKit** for PDF generation
- **express-rate-limit** for API rate limiting

### Deployment
- **Vercel** for frontend and backend hosting
- Environment configuration via `.env`

---

## Project Structure

```
nexcore-erp/
├── client/                    # React frontend application
│   ├── src/
│   │   ├── components/       # Reusable UI components
│   │   │   ├── layout/
│   │   │   └── ui/
│   │   ├── pages/            # Page components (Dashboard, Customers, etc.)
│   │   ├── context/          # React Context (Auth, Toast notifications)
│   │   ├── hooks/            # Custom React hooks (useApi)
│   │   ├── lib/              # Utilities (API configuration)
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── public/               # Static assets
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   └── vercel.json
│
├── server/                    # Express backend application
│   ├── src/
│   │   ├── routes/           # API endpoints
│   │   ├── db/               # Database initialization and migrations
│   │   ├── migrations/       # Database schema migrations
│   │   ├── services/         # Business logic (CRM, Inventory, Finance, etc.)
│   │   ├── middleware/       # Authentication, validation, error handling
│   │   ├── lib/              # Utilities and helpers
│   │   ├── pdf/              # PDF generation templates
│   │   ├── app.js            # Express app configuration
│   │   ├── config.js         # Environment configuration
│   │   └── index.js          # Server entry point
│   ├── package.json
│   └── vercel.json
│
├── CHANGELOG.md              # Detailed feature and migration history
├── .gitignore
└── vercel.json              # Deployment configuration

```

---

## Getting Started

### Prerequisites
- Node.js `>=22.12.0` (server) and `^20.19.0` (client)
- PostgreSQL database
- Git

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd nexcore-erp
   ```

2. **Install backend dependencies**
   ```bash
   cd server
   npm install
   ```

3. **Install frontend dependencies**
   ```bash
   cd ../client
   npm install
   ```

### Configuration

Create a `.env` file in the `server` directory:

```env
# Database
DATABASE_URL=postgresql://user:password@localhost:5432/nexcore

# Server
PORT=5000
NODE_ENV=development

# JWT
JWT_SECRET=your-secret-key-here

# Client URL (for CORS)
CLIENT_URL=http://localhost:5173
```

Create a `.env` file in the `client` directory:

```env
VITE_API_URL=http://localhost:5000
```

### Database Setup

From the `server` directory:

```bash
# Run migrations
npm run migrate

# Seed sample data (optional)
npm run seed

# Reset database (caution: destructive)
npm run db:reset
```

### Running Locally

**Terminal 1 - Backend:**
```bash
cd server
npm run dev
```
Server runs at `http://localhost:5000`

**Terminal 2 - Frontend:**
```bash
cd client
npm run dev
```
Frontend runs at `http://localhost:5173`

### Building for Production

```bash
# Build frontend
cd client
npm run build

# Frontend artifacts are in client/dist/

# Backend runs directly from src/ on Vercel
# or can be built: npm run build (if a build script exists)
```

---

## API Overview

### Authentication
- **POST** `/api/auth/login` — User login
- **POST** `/api/auth/register` — User registration
- **POST** `/api/auth/logout` — User logout
- **GET** `/api/auth/me` — Current user profile

### CRM
- **GET/POST** `/api/customers` — List and create customers
- **GET/PUT/DELETE** `/api/customers/:id` — Customer details and updates
- **GET/POST** `/api/quotes` — Quote management
- **POST** `/api/quotes/:id/convert` — Convert quote to sales order

### Inventory
- **GET/POST** `/api/inventory` — Stock levels
- **GET/POST** `/api/warehouses` — Warehouse management
- **POST** `/api/inventory/transfer` — Move stock between warehouses

### Sales & Orders
- **GET/POST** `/api/sales-orders` — Sales order CRUD
- **GET/POST** `/api/suppliers` — Supplier management

### Finance
- **GET/POST** `/api/invoices` — Invoice management
- **GET/POST** `/api/bank-reconciliation` — Bank transaction matching
- **GET** `/api/reports/financial` — Financial reports

### Payroll
- **GET/POST** `/api/employees` — Employee records
- **GET/POST** `/api/payroll` — Payroll processing

See detailed API documentation in the server routes for request/response schemas and authentication requirements.

---

## Database Schema

The project uses PostgreSQL with migrations managed in `server/src/migrations/`. Key entities:

- `users` — User accounts and authentication
- `customers` — Customer profiles
- `quotes` / `quote_versions` / `quote_items` — Quote lifecycle with versioning
- `sales_orders` / `sales_order_items` — Orders and line items
- `inventory` / `stock_levels` / `warehouses` — Multi-warehouse inventory
- `suppliers` — Supplier master data
- `invoices` / `invoice_items` — Billing
- `employees` — Payroll roster
- `bank_transactions` — Bank reconciliation

Run migrations with:
```bash
npm run migrate
```

---

## Development Workflow

### Code Style
- Frontend: ESLint configured for React + Hooks
  ```bash
  cd client
  npm run lint
  ```
- Backend: No linter currently configured; follow Node.js best practices

### Adding Features
1. Create database migration if schema changes required
2. Add API endpoint in server routes
3. Add business logic to services
4. Build React component in client
5. Test end-to-end locally
6. Update CHANGELOG.md with features and migration details

### Git Workflow
- Commit messages should reference features, fixes, or migrations
- See `CHANGELOG.md` for recent changes and commit structure

---

## Deployment

### Vercel
Both client and server are configured for Vercel deployment:

```bash
# Client deploys from client/ directory
# Server deploys from server/ directory
# See vercel.json in each for build and routing config
```

Environment variables must be set in Vercel project settings:
- `DATABASE_URL`
- `JWT_SECRET`
- `CLIENT_URL`
- `NODE_ENV`

---

## Testing

Currently, no automated test suite is in place. Consider adding:
- **Frontend**: Vitest + React Testing Library
- **Backend**: Jest + Supertest

---

## Known Limitations & Future Work

- No real-time collaboration features
- Limited audit trail / data change history
- Mobile UI not optimized
- API documentation could be expanded with OpenAPI/Swagger
- Test coverage is minimal

---

## Troubleshooting

### Port Already in Use
- Backend: Change `PORT` in `.env`
- Frontend: Vite will prompt to use a different port

### Database Connection Error
- Verify `DATABASE_URL` in `.env`
- Ensure PostgreSQL is running
- Check database exists and credentials are correct

### CORS Errors
- Verify `CLIENT_URL` and `VITE_API_URL` environment variables
- Ensure Express CORS middleware is configured correctly

---

## Contributing

This is a capstone project. Contributions should:
1. Follow the existing code structure and style
2. Include database migrations if schema changes
3. Update CHANGELOG.md with significant changes
4. Test locally before pushing

---

## License

Not specified. Clarify with project owner.

---

## Contact & Support

**Author**: Marlon Haynes  
**Email**: marlon.haynes.dev@gmail.com  
**GitHub**: [github.com/MarlonHaynes](https://github.com/MarlonHaynes)  

---

## Related Projects

NexCore ERP is the final system in a three-system pipeline:
1. **OnboardHub** — Employee and client onboarding
2. **SyncBridge** — Data synchronization and integration
3. **NexCore** — Comprehensive ERP system (this project)

Accompanied by **WorkForce Analytics DB** — PostgreSQL HR analytics companion.

Monitored by **ClearWatch** — system health and performance tracking.
