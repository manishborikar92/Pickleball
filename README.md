# Baseline Arena — Pickleball Court Booking Platform

A production-grade, end-to-end court booking and player engagement platform tailored for Pickleball venues. The system features a responsive Next.js frontend, an Express.js/PostgreSQL backend abstracted via Prisma ORM, automated WhatsApp OTP authentication, and Razorpay payment integration.

---

## 1. Project Overview & Problem Statement

### 1.1 Problem Statement
Booking court slots for Pickleball historically suffers from:
- **Double Booking**: Concurrent users attempting to select and pay for the same time slot at the same venue.
- **State Loss during Auth**: Forcing users to leave checkout flows to log in or register, causing slot selection loss.
- **Complex Schedule Management**: Venues require customized hourly pricing, schedule overrides for holidays, and specific locking windows (e.g., 10-minute hold limits).

### 1.2 Our Solution
This platform solves these friction points through:
1. **Atomic Booking holds**: Utilizing a PostgreSQL partial unique index (`booking_slots_no_double_book`) to enforce slot exclusivity atomically at hold time, preventing double bookings.
2. **In-Context Authentication**: A client-side state preservation architecture utilizing pop-up/bottom-sheet modal OTP validations. The user never navigates away from their booking configuration during registration.
3. **Role-Based Access Control (RBAC)**: Custom routing proxy mapping roles contextualized per venue, allowing operators to manage schedules dynamically.

---

## 2. Technology Stack

### 2.1 Frontend (`web/`)
- **Core Framework**: Next.js 16 (App Router, Cache Components, Partial Prerendering, Server Components)
- **Styling**: Tailwind CSS 4 (premium dark aesthetic with CSS custom properties)
- **State Management**: Server-side session via `verifySession()` — no global client auth context
- **Proxy**: Dynamic `src/proxy.js` at the edge — cookie-presence redirects, route guards, and proactive token refresh
- **Route Groups**: `(marketing)`, `(booking)`, `(auth)`, `(dashboard)`, `(admin)`
- **Customer Profile**: Authenticated customers can update their normalized name at `/dashboard/profile`, backed by `PATCH /api/v1/users/me`.

### 2.2 Backend (`server/`)
- **Core Framework**: Express.js (Node.js 24 recommended)
- **ORM**: Prisma Client mapping PostgreSQL tables
- **Validation**: Joi schema validators guarding routing controllers
- **Security**: Bcrypt (admin passwords), Helmet headers, cookie-parser, and Express Rate Limiters
- **Admin accounts and users**: Venue super-admin invitations, email activation/recovery, enforced password changes, account directory and lifecycle controls, customer lookup, histories, wallet credits and verified phone updates. See [ADR-016](docs/adrs/ADR-016-admin-user-management.md) and [admin lifecycle setup](docs/operations/02-SETUP-GUIDE.md#admin-lifecycle-email).

### 2.3 Database (`server/prisma/`)
- **Engine**: PostgreSQL
- **Key Models**: `User`, `Venue`, `Court`, `BookingSlot`, `Booking`, `Payment`, `WalletTransaction`

---

## 3. Repository Structure

```
.
├── package.json, package-lock.json # Root development commands and runner
├── .nvmrc                         # Recommended Node.js version
├── scripts/init-local-env.mjs     # Non-overwriting local environment setup
├── llms.txt                       # Machine-readable AI entrypoint
├── docs/                          # Authority documentation layer
│   ├── README.md                  # Documentation entrypoint & ADR registry
│   ├── product/                   # Business requirements & logic specs
│   ├── specs/                     # API & Database schema contracts
│   ├── integrations/              # Razorpay & WhatsApp gateway specifications
│   ├── operations/                # VM deployment, Dokploy config, & costings
│   ├── ai/                        # AI context (Implementation details)
│   └── adrs/                      # Architectural Decision Records
├── server/                        # Express API Backend
│   ├── prisma/                    # Schema definition, migrations, & seeding
│   ├── src/                       # Backend module controller/service logic
│   └── tests/                     # Node native unit/integration tests
└── web/                           # Next.js 16 App Router Frontend
    ├── src/app/                   # Pages: (marketing), (booking), (auth), (dashboard), (admin)
    ├── src/components/            # UI components (features, layout, shared, seo)
    ├── src/lib/                   # Shared logic: dal/ (httpClient, session), actions/, services/, schemas/
    └── src/proxy.js               # Edge proxy (cookie redirects + proactive token refresh)
```

---

## 4. Local Development Quick Start

### 4.1 Prerequisites

- Node.js 24 LTS recommended (`.nvmrc`); supported versions are 20.19+, 22.13+ within their major versions, and 24+.
- npm and a running local PostgreSQL instance.

### 4.2 Install, configure and run from the repository root

1. Clone the repository, enter its root directory and install:

   ```bash
   npm run setup
   ```

   This installs the root, server and web dependencies using their respective lockfiles and creates `server/.env` and `web/.env.local` from their templates if absent. Existing environment files are preserved. Run `npm run env:init` separately to create missing files without reinstalling.
2. Configure `server/.env` with a local `DATABASE_URL`, a unique JWT secret, and Razorpay Test Mode credentials (see the [Test Mode setup](docs/integrations/04-RAZORPAY-TEST-SETUP.md)). Keep OTP in sandbox mode, notification dispatch in dry-run mode and admin email disabled until you configure their existing providers. In `web/.env.local`, keep the local API URL and configure MapTiler if needed.
3. Initialize your local development database explicitly:

   ```bash
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

   Optional initial admin credentials are documented in [server/README.md](server/README.md#32-initialize-database). The setup script performs no migrations or seeding.
4. Start both applications:

   ```bash
   npm run dev
   ```

   Open the frontend at [http://localhost:3000](http://localhost:3000). The API runs at [http://localhost:5000](http://localhost:5000) by default. The root combined commands use port 3000 for web and the API's configured `PORT`; both processes share the terminal, and Ctrl+C stops them.

### 4.3 Root commands

| Command | Purpose |
|---|---|
| `npm run dev:server` / `npm run dev:web` | Run a single development process |
| `npm run db:deploy` | Apply committed migrations to the explicitly configured database |
| `npm run lint` | Lint both packages |
| `npm test` | Run server tests, then frontend tests |
| `npm run test:server` / `npm run test:web` | Run one test suite |
| `npm run build` | Generate Prisma client and compile the Next.js production build |
| `npm start` | Start both built/configured applications locally |
| `npm run test:e2e` | Run Playwright workflows with a test database and prepared frontend build |
| `npm run postman:generate` | Regenerate API collections |

For backend tests, point `DATABASE_URL` at a disposable loopback PostgreSQL database ending in `_test`, apply `npm run db:deploy` and seed it. Disable live admin email for tests. For browser tests, build with `API_BASE_URL` and `NEXT_PUBLIC_API_BASE_URL` set to `http://127.0.0.1:5501`, set `LIFECYCLE_TEST_DATABASE_URL` to the disposable database, and install Chromium using `npm --prefix web exec -- playwright install chromium`. See the [backend](server/README.md#4-testing-instructions) and [frontend](web/README.md) guides for fixture details. The application packages retain independent lockfiles, environment files and deployment commands.

---

## 5. Authoritative Documentation Directory

- **Project Scopes**: [docs/product/01-PROJECT-OVERVIEW.md](docs/product/01-PROJECT-OVERVIEW.md)
- **Approved current scope and deferred work**: [Feature Implementation Audit](docs/audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md) and [Future Work](docs/product/04-FUTURE-WORK.md)
- **Business Logic & RBAC Rules**: [docs/product/02-BUSINESS-LOGIC.md](docs/product/02-BUSINESS-LOGIC.md)
- **Database Schema Schema**: [docs/specs/01-DATABASE-SCHEMA.md](docs/specs/01-DATABASE-SCHEMA.md)
- **API Rest Routing**: [docs/specs/02-API-SPECIFICATION.md](docs/specs/02-API-SPECIFICATION.md)
- **Razorpay Payment webhook Verification**: [docs/integrations/02-PAYMENT-INTEGRATION.md](docs/integrations/02-PAYMENT-INTEGRATION.md)
- **VM Setup & Dokploy configuration**: [docs/operations/02-SETUP-GUIDE.md](docs/operations/02-SETUP-GUIDE.md)

---

## 6. Implementation Context (AI Context Hub)

For developers and AI coding agents, the [docs/ai/](docs/ai/) directory houses deep, implementation-derived context:
- **Major Modules & Integrations**: [docs/ai/01-IMPLEMENTATION-OVERVIEW.md](docs/ai/01-IMPLEMENTATION-OVERVIEW.md)
- **Repository Mappings**: [docs/ai/02-CODEBASE-MAP.md](docs/ai/02-CODEBASE-MAP.md)
- **Feature Completion Checks**: [docs/ai/03-IMPLEMENTATION-STATUS.md](docs/ai/03-IMPLEMENTATION-STATUS.md)
- **Active Issues & compromises**: [docs/ai/04-ISSUES-AND-DEBT.md](docs/ai/04-ISSUES-AND-DEBT.md)
- **Update triggers & Authority Rules**: [docs/ai/05-MAINTENANCE-RULES.md](docs/ai/05-MAINTENANCE-RULES.md)
