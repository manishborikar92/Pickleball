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
2. Create environment file:
   ```bash
   cp .env.example .env
   ```
   *Configure the `DATABASE_URL` with your local PostgreSQL credentials.*

### 3.2 Initialize Database
1. Run Prisma migrations:
   ```bash
   npm run prisma:migrate
   ```
   *Note: Do NOT use `npx prisma db push` as it will drop custom PostgreSQL partial indexes (such as the double-booking concurrency index).*
2. Seed the database with base venues, courts, roles, and pricing variables:
   ```bash
   npm run prisma:seed
   ```

For the initial super admin, provide `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` through the environment before seeding. Subsequent application users are invited by an authorized venue super admin.
3. Generate the Prisma client build:
   ```bash
   npm run prisma:generate
   ```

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

The full suite includes PostgreSQL-backed tests. Set `DATABASE_URL` to a disposable loopback database with a name ending in `_test`, apply `npm run prisma:deploy`, generate the client, and run `npm run prisma:seed` to initialize roles and permissions. Set `ADMIN_AUTH_EMAIL_MODE=disabled` for this test process if local email configuration enables Resend.

Customer OTP tests cover the 30-second send cooldown, retry metadata, latest-code verification, concurrent sends and consumption on PostgreSQL, and linked admin identity isolation. The generated Auth Postman collection validates resend timing and the customer scope on verification. Test mode uses the configured deterministic OTP without live WhatsApp delivery.

Admin operations tests cover calendar changes, date/court exception filters, venue authorization, competing interval reservations, cash and outbox atomicity, and the legacy migration preflight. `admin-courts.test.js` also verifies court metadata, revision conflicts, booking and payment races, and seed preservation. Use the generated Admin Operations Postman collection with a test admin session, venue and court IDs, venue-local date, and a fresh UUID for each new reservation. Set `courtUpdatedAt` from the selected court's `updated_at` before PATCH and refresh it after updates. Enable the optional query parameters in the daily exception list request to test court, date and pagination filters.

Pricing tests use the same disposable database. `admin-pricing.test.js` covers venue access, coupon and rule CRUD, and CLI parity. `coupon-redemption.test.js` checks wallet, cash and Razorpay confirmation, including racing confirmations and rollback. `coupon-redemption-migration.test.js` verifies a populated upgrade. In Postman, set `couponId` or `pricingRuleId` from the create response before exercising PATCH. Add the next eligible `coupon_code` to the booking or walk-in example to exercise redemption. Use the discounted walk-in quote as `amount_paid`.

### 4.2 Coverage
To run tests with code coverage metrics:
```bash
npm run test:coverage
```

---

## 5. Operational Scripts

Standalone maintenance and provisioning utilities live in `server/scripts/` and are run directly with Node (they load `.env` via the shared config, so run them from the `server/` directory).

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
