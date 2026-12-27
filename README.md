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
- **Venue administration**. The dashboard groups Operations, Venue management and Administration. Bookings includes separate customer bookings, walk-ins and court blocks. Rewards and Notifications share the venue-scoped API structure. See [ADR-017](docs/adrs/ADR-017-admin-workflows.md).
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

   This installs the root, server and web dependencies using their respective lockfiles and creates `server/.env.local` and `web/.env.local` from their templates if absent. Existing environment files are preserved. Run `npm run env:init` separately to create missing files without reinstalling. If updating an older checkout, rename the existing private `server/.env` to `server/.env.local` before running setup, provided the destination does not already exist.

   On npm versions that require explicit dependency install-script approvals, the package manifests allow the locked Prisma and native-module setup hooks by version. Review the applicable approvals when updating those dependency versions. The Scarf install analytics hook is denied.
2. Configure `server/.env.local` with a local `DATABASE_URL`, a unique JWT secret, and Razorpay Test Mode credentials (see the [Test Mode setup](docs/integrations/04-RAZORPAY-TEST-SETUP.md)). Keep OTP in sandbox mode, notification dispatch in dry-run mode and admin email disabled until you configure their existing providers. In `web/.env.local`, keep the local API URL and configure MapTiler if needed.
3. Initialize your local development database explicitly:

   ```bash
   npm run db:generate
   npm run db:deploy
   npm run db:seed
   ```

   Required designated first-admin credentials are documented in [server/README.md](server/README.md#32-initialize-database). The setup script performs no migrations or seeding.
4. Start both applications:

   ```bash
   npm run dev
   ```

   Open the frontend at [http://localhost:3000](http://localhost:3000). The API runs at [http://localhost:5000](http://localhost:5000) by default. The root combined commands use port 3000 for web and the API's configured `PORT`; both processes share the terminal, and Ctrl+C stops them.

Both local files are Git-ignored. Local environment initialization creates them only when `NODE_ENV` is unset or `development`. The backend and Prisma load `server/.env.local` under those same mode rules, and injected process variables take precedence. Backend tests explicitly use synthetic test configuration. Staging and production deployments supply environment variables through the platform or secret manager, including an explicit backend `NODE_ENV=staging` or `NODE_ENV=production` for the API and migration jobs. Next.js uses its native environment resolution and `NODE_ENV=production` for deployed staging and production builds. See the [backend environment rules](server/README.md#environment-configuration) and [frontend environment rules](web/README.md#environment-configuration).

### 4.3 Root commands

| Command | Purpose |
|---|---|
| `npm run dev:server` / `npm run dev:web` | Run a single development process |
| `npm run db:migrate` | Create and apply migrations during local development (requires a shadow database) |
| `npm run db:deploy` | Apply reviewed, committed migrations in local development, staging and production |
| `npm run lint` | Lint both packages |
| `npm test` | Run server tests, then frontend tests |
| `npm run test:server` / `npm run test:web` | Run one test suite |
| `npm run build` | Generate Prisma client and compile the Next.js production build |
| `npm start` | Start both built/configured applications locally |
| `npm run test:e2e` | Run Playwright workflows with an approved isolated scratch schema and prepared frontend build |
| `npm run postman:generate` | Regenerate API collections |

When changing `server/prisma/schema.prisma`, use `npm run db:migrate -- --name add_feature --create-only` to draft a migration once shadow database use is permitted in the development environment. Review the SQL before applying it with `npm run db:deploy`, then run `npm run db:generate` to update Prisma Client. Use `db:deploy` in production release pipelines. See the [migration workflow](docs/operations/03-DATABASE-OPERATIONS.md#development-and-production-migration-workflows) for shadow database requirements and SQL review guidance.

Use `--` before options for an underlying command, for example `npm run test:web -- --test-name-pattern=normalize` or `npm run lint:server -- --max-warnings=0`. The combined `test` and `lint` workflows forward options to both packages in sequence. Options to `npm run setup` apply to each `npm ci` step; run `npm ci` in an individual package for location-specific options. Options to `npm run build` apply to the Next.js build after Prisma Client generation. Use `dev:server` for Nodemon options and `dev:web` or `start:web` for Next.js options. Configure the API through environment variables such as `PORT`. API startup, database seeding, Postman generation and local environment initialization accept `--help` for usage and otherwise require no command-line options.

Database-backed tests require the current development database and a verified scratch schema with a restricted login. The default application connection must never be used by mutation fixtures. Set the separately provided `TEST_DATABASE_URL` and `TEST_DATABASE_SCHEMA` for the test process only. The browser test build uses `API_BASE_URL=http://127.0.0.1:5501`. See the [backend](server/README.md#4-testing-instructions), [frontend](web/README.md), and [database operations guide](docs/operations/03-DATABASE-OPERATIONS.md) for the required isolation proof. The application packages retain independent lockfiles, environment files and deployment commands.

---

## 5. Authoritative Documentation Directory

- **Project Scopes**: [docs/product/01-PROJECT-OVERVIEW.md](docs/product/01-PROJECT-OVERVIEW.md)
- **Outstanding and deferred work**: [Feature Implementation Audit](docs/audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md) and [Future Work](docs/product/04-FUTURE-WORK.md)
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
