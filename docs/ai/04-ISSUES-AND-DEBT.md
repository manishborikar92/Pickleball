# 04-ISSUES-AND-DEBT

Admin lifecycle and administrative account/customer management are implemented. Live Resend delivery, replacement-phone OTP and wallet-credit WhatsApp delivery, ingress log redaction (including phone lookup query strings), and the coordinated database rollout remain operational checks. See the [setup guide](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email).

This document logs active codebase issues, test suite statuses, environment sandbox behaviors, planned refactoring operations, and technical compromises (debt).

The approved scope retains three application gaps for subsequent implementation. See the [feature audit](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md) and [future work](../product/04-FUTURE-WORK.md) for the retained and deferred items. R2, additional immediate WhatsApp events, operator venue settings and the deferred review presentation work require no new external service for the current scope.

---

## 1. Active Issues & Anomalies

### 1.1 Codebase Bugs
- *No active codebase bugs are reported.*
- Bugs are logged here upon verification of unit/integration test failures or reports from staging environments. Resolving a bug and committing its fix removes it from this file.

### 1.2 Environment Discrepancies
- **Local OTP Provider**: Sandbox mode uses the deterministic code `123456` and returns it in the backend send response; test mode uses `OTP_TEST_CODE`. These modes simulate OTP delivery without calling Meta. Live resend delivery requires production WhatsApp provider configuration and an authorized delivery check.
- **Test database**: Mocked route tests work with the database health probe disabled. PostgreSQL-backed suites require a proven scratch schema within the existing development database, with a restricted login and synthetic rows.
- **Admin overview/cancellation/block release validation (2026-12-21)**: Database-independent tests, lint, build and a synthetic-API browser smoke passed. The isolated PostgreSQL and integrated Playwright suites are awaiting an approved scratch connection. The tests fail closed at setup when the connection variables are absent.
- **Prisma PostgreSQL adapter:** Integration/browser runs can emit the `pg` concurrent-query deprecation warning for relational includes inside interactive transactions. Current pg 8 regression suites pass; review the adapter behavior before upgrading to pg 9.

---

## 2. Test Suite Execution & Status

Our QA gating requires all tests to pass prior to merging.

### 2.1 Backend Tests (`server/tests/`)
- **Framework**: Built using the native Node.js test runner (`node --test`), keeping testing free of third-party package dependencies like Jest.
- **Coverage**: Route and unit tests, PostgreSQL migration and concurrency tests, and payment, wallet and notification regression cases.
- **Execution Command**:
  ```bash
  cd server/
  npm run test
  ```

### 2.2 Frontend Tests (`web/tests/`)
- **Framework**: Node.js native test runner for pure logic (RBAC, Zod schemas — including the reward
  mechanism editor's, normalizers, booking engine, the checkout service, review-status resolvers, and notifications schemas/normalizers).
- **Browser coverage**: The Playwright suites exercise customer login, resend, onboarding and checkout auth, admin account lifecycle, user management, login UX, admin scheduling, court editing and booking operations against an approved isolated scratch schema in the existing development database. The shared loopback fixture resets its login and OTP quotas between independent browser scenarios. Browser workflows run serially to isolate changes to the seeded venue and shared fixture state.
- **Execution Command**:
  ```bash
  cd web/
  npm run test
  ```

### 2.3 Frontend Quality Gates (`web/`)
- Lint (incl. the `@/app/*` module-boundary rule — ADR-W009) and the Next.js build both pass.
- **Execution Command**:
  ```bash
  cd web/
  npm run lint && npm run test && npm run build
  ```

---

## 3. Planned Refactoring Actions

- **Venue ownership**: The Venues module owns court details and operational status, hours, exceptions and venue pricing definitions. The Bookings module owns customer holds, walk-ins, administrative booking blocks and coupon redemption at confirmation.

---

## 4. Technical Compromises & Debt

As development progresses, we record architectural compromises to ensure they are addressed in future scaling cycles:

### 4.1 Database-Backed Session Rotation
- **Compromise**: Session tokens and refresh histories are stored directly in PostgreSQL tables (`auth_sessions` and `refresh_tokens`).
- **Debt Impact**: Session checks add database reads to authenticated requests, and refresh requests write the token rotation history.
- **Remediation Plan**: Measure session-store scaling requirements before considering the deferred Redis integration. Preserve persisted session revocation and token reuse safeguards in any future design.

### 4.2 Concurrent Refresh in Multi-Instance Deployments
- **Current behavior**: The backend derives the 10-second grace period from the persisted revocation timestamp, successor token reference and active session.
- **Scaling verification**: Exercise concurrent refresh and reuse detection across API instances before scaling out. A shared rate-limit store remains deferred infrastructure work.

### 4.3 No Release-Hold Endpoint (Holds Only Time Out)
- **Compromise**: ADR-004 deliberately provides no customer endpoint to release a booking hold. Abandoned holds expire after the 10-minute TTL. A terminal coupon rejection releases the hold through the payment flow described in ADR-015.
- **Debt Impact**: A user who commits and then abandons payment keeps the slots locked for other customers until the TTL lapses, and the abandoned hold counts toward the 2-active-holds-per-user velocity cap (`HOLD_LIMIT_EXCEEDED` on a third commit within the window). Both effects are bounded at 10 minutes.
- **Remediation Plan**: If abandoned-hold contention becomes measurable, add an owner-scoped `POST /bookings/:bookingId/release` (idempotent; only from `pending_payment`, reusing `repository.expireBooking`) and call it from the web client when the user explicitly discards a committed checkout.
