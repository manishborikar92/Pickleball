# Express API Backend Server

The Express.js REST API server is the core business logic engine, database coordinator, and integration orchestrator for the Pickleball booking platform.

---

## 1. Responsibilities

- **Authentication & Sessions**: Manages customer OTP and admin password sessions, venue-scoped invitations, activation, recovery, and forced password change. The scheduler dispatches the encrypted Resend outbox. See the [admin lifecycle setup](../docs/operations/02-SETUP-GUIDE.md#admin-lifecycle-email).
- **Administrative user management**: Venue-qualified account lifecycle and customer support APIs, transactional audit records, manual-credit submission keys and replacement-phone verification. The `admin-user-management` integration and migration suites exercise lifecycle, authorization, accounting and phone ownership on PostgreSQL.
- **Database Coordination**: Abstracts PostgreSQL queries using Prisma ORM. Encapsulates connection pools and atomic database-level unique constraint checks (partial unique index).
- **Validation**: Guards all endpoints via Joi schema validations, rejecting dirty payloads before processing.
- **Integrations**: Connects to WhatsApp Business API and Razorpay gateway, and handles webhook security validation.

---

## 2. Codebase Structure

All server code resides in `server/src/`:
- `config/`: System config loaders and validation guards.
- `core/`: Application lifecycle hooks and server initializers.
- `lib/`: Shared clients (e.g. Prisma client instance in `prisma.js`).
- `middleware/`: Error loggers, request limits, and authorization checks.
- `modules/`: Domain-driven component folders. Each folder contains its own route mappings, validators, controllers, and services.

---

## 3. Local Development Quick Start

For the full platform, follow the [root quick start](../README.md#4-local-development-quick-start). The root `npm run setup` installs this package and initializes its environment, and `npm run dev:server` starts the API alone. The standalone instructions below remain available.

### 3.1 Initial Setup
1. Open a shell and enter the server directory:
   ```bash
   cd server/
   npm ci
   ```
2. Copy `.env.example` to `.env.local` if the destination is absent, or run `npm run env:init` from the repository root to initialize missing local files safely. If an older private `server/.env` exists, rename it to `server/.env.local` only if the destination is absent. Configure `DATABASE_URL` with the existing local PostgreSQL credentials.

#### Environment configuration

| Mode | Source |
| --- | --- |
| Development or unset `NODE_ENV` | Injected process variables first, then `server/.env.local` for missing values |
| Test | Explicit `server/.env.test`, optional restricted `server/.env.scratch`, and test-process variables |
| Staging | Deployment-injected variables with backend `NODE_ENV=staging` |
| Production | Deployment-injected variables with backend `NODE_ENV=production` |

The API and Prisma use the same [local environment loader](src/config/load-environment.js). The local file is resolved relative to the server package, so startup, maintenance tools and Prisma commands use the same configuration regardless of the invoking directory. Existing process variables, including intentionally empty ones, take precedence. Local file loading is disabled in test, staging and production modes. Backend Node test processes require `NODE_ENV=test` and fail if an inherited mode conflicts. Keep `NODE_ENV=development` in the local file and select deployed modes through the process environment before starting the API or running Prisma commands.

Keep real local credentials in the ignored `server/.env.local`. Use `.env.example` as the versioned configuration reference. `.env.test` contains synthetic test settings, and `.env.scratch` is optional, private and restricted to database-backed test processes. Store production and staging credentials separately in the deployment platform's secret store. Set `DATABASE_URL` on migration jobs as well as the deployed API. Client generation and schema validation can run without database credentials.

### 3.2 Initialize Database

The verified baseline has been applied to the existing `pickleball_razorpay_dev` database. Use the following commands when initializing an explicitly configured empty application schema. For routine updates to an initialized development database, run `prisma:deploy` and `prisma:generate`.

```bash
npm run prisma:deploy
npm run prisma:generate
npm run prisma:seed
```

On an empty application schema the seed requires the designated private `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD`, and creates launch configuration and the first super-admin in one transaction. When application records already exist, it validates and reports differences without application data writes. Subsequent administrators are invited using the normal authorized workflow.

For future changes to the Prisma schema, run the development-only command from `server/`:

```bash
npm run prisma:migrate -- --name add_feature --create-only
```

This drafts the next migration. Prisma requires a shadow database even with `--create-only`, so use the command only when shadow database use is permitted. Review the generated SQL, then apply the migration with `npm run prisma:deploy` and regenerate Prisma Client with `npm run prisma:generate`. Keep `prisma:deploy` as the migration command for staging and production releases. Its root equivalent is `npm run db:deploy`.

See the [database migration workflows](../docs/operations/03-DATABASE-OPERATIONS.md#development-and-production-migration-workflows) for details.

### 3.3 Running Development Server
Start the Express server on port `5000`:
```bash
npm run dev
```

---

## 4. Testing Instructions

The server test suite utilizes the native Node.js test runner (`node --test`), keeping testing free of heavy third-party framework dependencies.

### 4.1 Run Tests
To run all unit and integration tests:
```bash
npm run test
```

`npm run test:pure` runs unit tests and HTTP route tests with injected dependencies. `npm run test:database` runs the isolated PostgreSQL suites serially; it requires the approved restricted connection and scratch schema. The optional ignored `.env.scratch` file can provide `TEST_DATABASE_URL` and `TEST_DATABASE_SCHEMA` only for these test processes.

Use `npm run test:unit` or `npm run test:integration` for one database-independent suite. The shared test launcher discovers the selected `.test.js` files and forwards Node test options before the file paths on all supported Node versions. For example, `npm run test:pure -- --test-name-pattern=pricing` filters by test name. The full and database suites enforce serial execution.

The full suite includes PostgreSQL-backed tests. Use the existing development database `pickleball_razorpay_dev` with a separately authorized scratch schema and a verified restricted login (`pickleball_user` or an explicitly authorized temporary role matching `pickleball_<scratch-schema>`). Set `TEST_DATABASE_URL` and `TEST_DATABASE_SCHEMA` explicitly in the test process. A verified scratch connection checks the database, schema, login, search path and absence of access to application tables in `public` on every connection. Apply the baseline and all forward migrations, then initialize synthetic data only in the scratch schema before running mutations. The test entry points load `.env.test` explicitly, and the backend loader skips `.env.local` in test processes. Admin email and notifications use test/dry-run transports.

Customer OTP tests cover the 30-second send cooldown, retry metadata, latest-code verification, concurrent sends and consumption on PostgreSQL, and linked admin identity isolation. The generated Auth Postman collection validates resend timing and the customer scope on verification. Test mode uses the configured deterministic OTP without live WhatsApp delivery.

Admin operations tests cover calendar changes, date/court exception filters, venue authorization, competing interval reservations, cash and outbox atomicity, and direct current database integrity constraints. `admin-courts.test.js` also verifies court metadata, revision conflicts, booking and payment races, and seed preservation. Use the generated Admin Operations Postman collection with a test admin session, venue and court IDs, venue-local date, and a fresh UUID for each new reservation. Set `courtUpdatedAt` from the selected court's `updated_at` before PATCH and refresh it after updates. Use the corresponding observed revision for schedule, exception, pricing, coupon and reward edits. For exception deletion supply the revision in the query. Enable the optional query parameters in the daily exception list request to test court, date and pagination filters.

`admin-booking-transitions.test.js` covers overview capture-cohort revenue, venue isolation, settlement credit, cancellation replay, block release, and notification invalidation. For Postman cancellation, set `bookingId` to an upcoming confirmed or walk-in booking and reuse the UUID submission key only for an identical retry. For release, set `bookingId` to an active administrative block.

Prisma uses `src/lib/transaction-pg.js` for both normal and restricted test connections. Each transaction queues its statements, savepoints and final release in order on its own client. Independent pool queries and separate transactions remain concurrent. To trace driver warnings, run the database suite with `NODE_OPTIONS=--trace-deprecation`. The transaction tests cover ordered execution, error propagation, rollback and connection reuse.

The dashboard database tests in `tests/database/user-booking-pagination.test.js` use the restricted scratch schema for owner-scoped booking groups, overview and ledger reads. Deploy web and API changes together because wallet history now uses `GET /api/v1/users/me/wallet/transactions` and reward lists are paginated. No dashboard migration is required.

Pricing tests use the same verified scratch schema. `admin-base-rates.test.js` covers rate validation, permissions, concurrent edits, missing-rate repair, audit rollback, preview parity, hold preservation and database constraints. In Postman, set `courtId` and `baseRateUpdatedAt` from the base-rate list before PUT. For a missing row, send JSON null as `expected_updated_at`. Set `slotDate` and the local start time to preview one slot. `admin-pricing.test.js` covers venue access, coupon and rule CRUD, and CLI parity. `coupon-redemption.test.js` checks wallet, cash and Razorpay confirmation, including racing confirmations and rollback. `coupon-redemption-constraints.test.js` verifies current redemption uniqueness and terminal rejection constraints. In Postman, set `couponId` or `pricingRuleId` from the create response before exercising PATCH. For pricing rule DELETE, set `pricingRuleId` and `pricingRuleUpdatedAt` from the latest rule list. A successful deletion returns 204 and records the previous definition in the audit log. Add the next eligible `coupon_code` to the booking or walk-in example to exercise redemption. Use the discounted walk-in quote as `amount_paid`.

Customer booking pagination is covered by `user-booking-pagination.test.js` in the scratch database suite, including histories exceeding 20 bookings, status-filtered totals, stable ordering, owner isolation and out-of-range pages. `users-repository-pagination.test.js` verifies reconciliation when the matching collection changes between the count and row reads. The Users Postman collection has optional `status`, `page`, and `limit` parameters on the current-user bookings request.

### 4.2 Coverage
To run database-independent tests with code coverage metrics:
```bash
npm run test:pure -- --experimental-test-coverage
```

With the authorized scratch schema available, use `npm test -- --experimental-test-coverage` to include the PostgreSQL suite.

---

## 5. Operational Scripts

Standalone maintenance and provisioning utilities live in `server/scripts/` and are run directly with Node from the `server/` directory. They use the shared backend environment configuration. Run `node scripts/generate-token-secrets.mjs --check` to verify the effective JWT and admin-outbox secret settings without displaying their values.

### 5.1 Create a Promo Code
Provisions one coupon through the same creation service used by the venue pricing API. Codes are normalized to uppercase and must be unique. Duplicates and unknown venues are rejected with a clear message and a non-zero exit code. Omit `--venue` for a platform-wide coupon. Usage limits apply on booking confirmation.

```bash
# Platform-wide 10% coupon
npm run promo:create -- --code=WELCOME10 --type=percentage --value=10

# Venue-scoped ₹150 flat coupon, capped at 500 total redemptions
npm run promo:create -- --code=FLAT150 --type=flat --value=150 \
  --venue=<venue-uuid> --max-uses-total=500

# Full option reference
npm run promo:create -- --help
```

Add `--json` to print the created coupon to stdout. See `scripts/create-promo-code.mjs` for the complete flag list.

---

## 6. Deeper Documentation References

- **Database Schemas & Relations**: [docs/specs/01-DATABASE-SCHEMA.md](../docs/specs/01-DATABASE-SCHEMA.md)
- **API Router Route Definitions**: [docs/specs/02-API-SPECIFICATION.md](../docs/specs/02-API-SPECIFICATION.md)
- **Implementation Status checklists**: [docs/ai/03-IMPLEMENTATION-STATUS.md](../docs/ai/03-IMPLEMENTATION-STATUS.md)
- **VM Setup & Deployment Runbook**: [docs/operations/02-SETUP-GUIDE.md](../docs/operations/02-SETUP-GUIDE.md)
