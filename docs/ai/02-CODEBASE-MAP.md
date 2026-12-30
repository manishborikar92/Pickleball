# 02-CODEBASE-MAP

This document maps the repository layout, domain boundaries, module relationships, package dependencies, and requirement-to-file traceability mapping.

---

## 1. Repository Layout & File Mapping

The platform has a private root npm package for development orchestration and independent Next.js frontend and Express.js API packages. Each package has its own lockfile; the root commands are documented in the [repository README](../../README.md#4-local-development-quick-start).

```
/
├── package.json, package-lock.json # Root install, development and verification commands
├── .nvmrc                         # Recommended Node.js version
├── scripts/init-local-env.mjs     # Initializes missing environment files
├── scripts/run-npm-workflow.mjs   # Sequential root npm workflows and argument routing
├── scripts/run-node-tests.mjs    # Portable test discovery and Node test option forwarding
├── docs/                          # All documentation and AI context
│   ├── product/                   # Business rules and specs
│   ├── specs/                     # API and DB specs
│   ├── integrations/              # WhatsApp and Razorpay integration details
│   ├── operations/                # Costings and server setup guides
│   ├── ai/                        # AI context (this folder)
│   └── adrs/                      # Architectural Decision Records
├── server/                        # Express.js REST API
│   ├── prisma/                    # Schema definition and seeding
│   │   ├── schema.prisma          # Database schemas and index designs
│   │   ├── migrations/            # Consolidated baseline and forward migrations
│   │   ├── seed.mjs               # Seed script for roles and venues
│   │   └── seed-courts.mjs        # Create-only launch courts within the initialization transaction
│   ├── src/                       # Source files
│   │   ├── config/                # Shared development-only local env loader and validated runtime settings
│   │   ├── core/                  # Lifecycle hooks
│   │   ├── lib/                   # Prisma client and PostgreSQL transaction adapter
│   │   ├── middleware/            # Rate limiting, auth, logging guards
│   │   └── modules/               # Domain-driven backend modules
│   │       ├── auth/              # Customer OTP & admin password logic
│   │       ├── bookings/          # Selection, holds, waivers, and pricing
│   │       ├── health/            # Liveness/Readiness endpoints
│   │       ├── notifications/     # Outbox planner, dispatcher, transport, settings & logs (ADR-011)
│   │       ├── openapi/           # OpenAPI specs and Postman generation
│   │       ├── payments/          # Gateway logic: Razorpay REST client, authenticated verification, webhook and reconciliation queue
│   │       ├── reviews/           # Venue reviews: submission, public listing, and moderation
│   │       ├── rewards/           # Reward engine: issuance, reveal, vouchers, mechanisms, moderation
│   │       ├── users/             # User profile, wallet, and history
│   │       └── venues/            # Venues, courts, and availability
│   └── tests/                     # Node.js unit, injected HTTP integration and PostgreSQL tests
└── web/                           # Next.js 16 App Router Frontend
    └── src/
        ├── app/                   # Next.js Page routes (grouped by domain) — routing/composition only
        │   ├── (marketing)/       # Static/cached public pages (landing, about, gallery, terms, privacy, support)
        │   ├── (booking)/         # Dynamic booking flow (venue selection, checkout, confirmation)
        │   ├── (auth)/            # Customer auth and admin login, activation, recovery, change password
        │   ├── (dashboard)/       # Customer authenticated views (overview, bookings, wallet, rewards)
        │   └── (admin)/           # Admin dashboards (overview, bookings, schedule, pricing, rewards, courts, users, notifications, documentation)
        ├── components/            # Reusable UI React components (features, layout, shared, seo)
        ├── lib/                   # Inner reusable layers (never import from app/):
        │   ├── dal/               #   Data Access Layer — cacheable reads + httpClient + auth boundary (session.js)
        │   ├── admin-documentation/ #   Role-aware operator guides, local search, screenshot registry and private WebP files
        │   ├── services/          #   Multi-step domain logic (checkout, bookingStatus, reviewStatus)
        │   ├── actions/           #   Server Actions (auth, booking, review, rewards, rewardsAdmin, notificationsAdmin) + shared result contract (result.js)
        │   ├── schemas/           #   Shared Zod validation schemas (client + server)
        │   └── …                  #   normalizers, bookingEngine, rbac, auth, customerOtp, cookies, csp, safeNext
        ├── config/                # Application configuration (venue, metadata, map, gallery)
        ├── hooks/                 # Client-side hooks (useOverlay, useTable, useBookingSelection, useBookingStatusPoll, useCountdown)
        └── proxy.js               # Optimistic proxy: cookie-presence redirects + proactive token refresh
```

---

## 2. Module Ownership & Maintenance Guidelines

### 2.1 Backend Modules (`server/src/modules/`)
- **Database Client Layer (`server/src/lib/prisma.js`)**: Configures the connection pool, handles transaction logging, and logs query metrics. *Owner: Database Architect*.
- **Authentication Module (`server/src/modules/auth/`)**: Handles WhatsApp OTP, admin credential lifecycle, persisted session method, and JWT session cookies. `admin-lifecycle.service.js` owns invitation, recovery, password changes, and the Resend outbox worker. *Owner: Security Engineer*.
- **Customer OTP UI (`web/src/components/features/auth/`, `web/src/hooks/useCustomerOtp.js`, `web/src/lib/customerOtp.js`)**: Shared send/resend/verify request state, server-authoritative cooldown, masked phone display, dedicated login routing and onboarding name collection. Uses `lib/actions/auth.js` and the existing `useCountdown` hook.
- **User Profile & Wallet Module (`server/src/modules/users/`)**: Manages user onboard states, user profile fields, wallet ledger, and venue-scoped customer lookup, booking/reward history, credit issuance and verified phone changes (`admin-users.routes.js`, `admin-users.service.js`). *Owner: Core Developer*.
- **Reviews Module (`server/src/modules/reviews/`)**: Owns all `/reviews` routes — submission for completed bookings, public venue listings with rating summaries, the owner's own-review lookup, and permission-gated moderation. Reviews depend one-way on bookings (eligibility gate) and never the reverse. *Owner: Core Developer*.
- **Rewards Module (`server/src/modules/rewards/`)**: Owns customer `/rewards` and venue reward management routes — customer instance listing and atomic reveal, voucher redemption, mechanism management (`edit_pricing`), and moderation (`manage_bookings`). Its issuance service is injected into the bookings repository so instances are created inside the booking-confirmation transaction (ADR-010). *Owner: Core Developer*.
- **Notifications Module (`server/src/modules/notifications/`)**: Owns venue-scoped `GET/PATCH /notification-settings` and `GET /notifications` and the PostgreSQL outbox dispatcher sweeper job. Its planner service is injected into the bookings repository to insert reminder/review rows inside confirmation transactions (ADR-011). *Owner: Core Developer*.
- **API Spec & OpenAPI Modules (`server/src/modules/openapi/`)**: Compiles Swagger specs and serves OpenAPI schemas. *Owner: Tech Lead*.
- **Administrative identity management (`server/src/modules/auth/admin-accounts.*`, `server/src/shared/admin-management.js`)**: Venue account management, transaction-scoped authorization, deterministic identity locks and audit events. `admin-users.spec.js` describes both management APIs for generated Postman resources.

### 2.2 Frontend Components (`web/src/`)
- **Optimistic Proxy (`web/src/proxy.js`)**: Cookie-presence redirects and proactive token refresh before rendering. The backend and verified DAL session enforce authorization. *Owner: Security Engineer*.
- **Data Access Layer (`web/src/lib/dal/`)**: Cacheable reads + the `verifySession()` authorization boundary (`session.js`) with role/permissions from `/users/me`; `httpClient.js` is the stateless transport with refresh-on-401; `dal/notifications.js` reads venue toggles and dispatch logs. *Owner: Security Engineer / Core Developer*.
- **Server Actions (`web/src/lib/actions/`)**: Route-independent mutation entry points (auth/profile, booking, review, rewardsAdmin, notificationsAdmin) — validate (Zod) → authorize → call backend → revalidate. Imported by both components and route files; nothing under `components/`/`lib/`/`hooks/` imports from `@/app/` (ADR-W009, lint-enforced). *Owner: Core Developer*.
- **Action confirmations (`web/src/components/shared/Toast.js`)**. The root layout mounts the provider. Admin editors and the customer profile form use `useToast()` to start an attempt and publish one short success message. Keep actionable feedback beside its control. See [ADR-W005](../adrs/ADR-WEB-current-web-architecture.md#adr-w005--forms-and-checkout).
- **Shared Form Controls (`web/src/components/shared/Form.js`)**: Provides the stable dashboard form primitives reused by the profile editor (`Input` and `FormAlert`) and other application forms. The profile editor owns its explicit label, description, and error associations so this shared component remains backward-compatible. *Owner: Frontend Engineer*.
- **Cookie Management (`web/src/lib/cookies.js`)**: Centralized cookie operations (set, clear, extract). *Owner: Core Developer*.
- **Marketing Pages (`web/src/app/(marketing)/`)**: Static/cached pages with shared Header + Footer layout. *Owner: Frontend Engineer*.
- **Public Gallery (`web/src/app/(marketing)/gallery/`)**: Prerenders the catalog from `web/src/config/gallery.config.js`. The media viewer is in `web/src/components/features/gallery/`, and its local assets are in `web/public/`. Public browser coverage is in `web/e2e-public/`. *Owner: Frontend Engineer*.
- **Booking Flow (`web/src/app/(booking)/`)**: Dynamic booking; the checkout transaction runs server-side via `checkoutBookingAction`. The Standard Checkout handler uses `verifyPaymentAction` and opens the booking detail. *Owner: Frontend Engineer*.
- **Customer Dashboard (`web/src/app/(dashboard)/`)**: Renders overview, bookings, wallet, rewards, and the authenticated `/dashboard/profile` name-update form with Suspense streaming where applicable. My Bookings uses URL-backed `page`, `limit`, and `status` queries through the authenticated bookings DAL and shared `DataTable`. The profile page uses the shared dashboard shell and account-settings form composition. *Owner: Frontend Engineer*.
- **Admin Panel (`web/src/app/(admin)/`)**: Operator interface for bookings, schedules, pricing, rewards, notifications, courts and people. `lib/admin-navigation.js` defines tab visibility and allowed redirect parameters. `AdminTabs.js` and `AdminConfirmDialog.js` are in `components/features/admin/`. *Owner: Frontend Engineer*.
- **Admin Documentation (`web/src/app/(admin)/admin/documentation/`)**: The page and `images/[id]/route.js` share `lib/admin-documentation/guide.js`. `components/features/admin/documentation/` contains topic search and the screenshot viewer. `web/tests/admin-documentation.test.js` and `web/e2e/guide-capture.js` support coverage and capture. *Owner: Frontend Engineer*.
- **Shared Portal (`web/src/components/shared/Portal.js`)**: SSR-safe `createPortal` wrapper that projects overlay content under `document.body`. Any `position: fixed` dialog rendered deep in the tree must go through it — ancestor CSS containment contexts (transform/overflow/contain on layout wrappers) otherwise re-scope fixed positioning and clip the overlay (first hit: the reward scratch overlay). *Owner: Frontend Engineer*.

---

## 3. Dependency Mapping & Rationales

### 3.1 Backend Dependencies (`server/package.json`)
- **Prisma Client (`@prisma/client`)**: Chosen for type-safe query generation, migrations, and declarative database schema definitions.
- **Joi (`joi`)**: Enforces validation gating on all controllers, preventing dirty inputs from entering database queries.
- **Bcrypt (`bcrypt`)**: Admin passwords are hashed using standard bcrypt rounds to satisfy security standards.
- **Helmet (`helmet`)**: Configures HTTP headers (CSP, X-Frame-Options) to secure Express against web vulnerabilities.
- **Cookie Parser (`cookie-parser`)**: Extracts HTTP-only session cookies in middleware before JWT verification.
- **Supertest (`supertest`)**: Used in native Node tests to mock Express request handlers without binding to TCP ports.

### 3.2 Frontend Dependencies (`web/package.json`)
- **Next.js (`next`)**: Used for Server-Side Rendering (SSR), App Router layouts, and edge API route proxying.
- **Tailwind CSS (`tailwindcss`)**: Standard CSS framework chosen to construct a responsive, premium dark theme layout using custom colors (e.g., `#CBFF00` accent color).
- **Zod (`zod`)**: The one endorsed runtime dependency (ADR-W003) — one schema per input in `lib/schemas/*`, reused for client UX feedback and authoritative server-side validation inside every mutation action. Replaced the former hand-rolled, client-only `lib/validation.js`.
- **canvas-confetti (`canvas-confetti`)**: Celebration burst on reward wins (`RewardReveal`). Dynamically imported only at the reveal moment (zero initial-bundle cost), `disableForReducedMotion` honors the user's motion preference, and the win view never depends on it — the import failing is silent.

---

## 4. Specification-to-Code Traceability Mapping

This matrix establishes bidirectional mapping between product specifications and the corresponding codebase files.

| Spec Area | Target Specification | Database Tables | Backend Module | Frontend Component |
| :--- | :--- | :--- | :--- | :--- |
| **Venues & Courts** | `docs/product/01-PROJECT-OVERVIEW.md` | `Venue`, `Court` | `server/src/modules/venues` | `web/src/components/features/admin` |
| **Customer Auth** | `docs/product/02-BUSINESS-LOGIC.md` | `User`, `OtpRequest` | `server/src/modules/auth` | `web/src/components/features/auth` |
| **Admin Auth & Lifecycle** | `docs/product/02-BUSINESS-LOGIC.md` | `AdminCredential`, `AdminLifecycleToken`, `AdminAuthEmail`, `AuthSession` | `server/src/modules/auth` | `web/src/app/(auth)/admin` and dashboard `/admin/users` |
| **Admin Documentation** | ADR-018 | Existing session and venue roles | `/users/me` and venue lookup | `/admin/documentation`, `lib/admin-documentation`, protected image handler |
| **Admin Account Management** | `docs/specs/02-API-SPECIFICATION.md`, ADR-016 | `AdminCredential`, `VenueUserRole`, `AdminAuditEvent` | `server/src/modules/auth/admin-accounts.*` | `AdminAccountsManager.js`, `/admin/users` |
| **Admin Overview** | Product §10.3, API §10, ADR-014 | `Booking`, `BookingSlot`, `Payment`, `Refund`, venue calendar | `admin-overview.repository.js`, `admin-overview.service.js`, `admin-bookings.routes.js` | `/admin/overview`, `lib/dal/admin.js`, `AdminOverview.js`, `AdminTable.js` |
| **Admin Cancellation** | Product §§7.2–7.3, API §10, ADR-014, ADR-016 | `Booking`, `BookingSlot`, `WalletTransaction`, `User`, `Notification`, `AdminAuditEvent` | `admin-booking-state.js`, `admin-bookings.routes.js`, `bookings.repository.js`, `users/wallet-credit.js`, `shared/admin-management.js` | `/admin/bookings`, `BookingsManager.js`, `lib/actions/adminOperations.js` |
| **Admin Customer Management** | `docs/specs/02-API-SPECIFICATION.md`, ADR-016 | `User`, `WalletTransaction`, `PhoneChangeChallenge`, `AdminAuditEvent`, `Notification` | `server/src/modules/users/admin-users.*` | `CustomerManager.js`, `web/src/lib/actions/admin-users.js`, `/admin/users` |
| **Scheduling Engine & Admin Calendar** | Product §3 and §10.1, API §6 and §10 | `Schedule`, `ScheduleException` | `server/src/modules/venues` (`venue-calendar.js`, `admin-calendar.*`) | Court schedule statuses and effective hours in the customer booking grid, modified-hours validation in `/admin/schedule` |
| **Admin Court Management (Active and Offline)** | Product §10.1, API §10, ADR-014 | `Court`, `BookingSlot` | `server/src/modules/venues/admin-courts.*`, `admin-calendar.repository.js`, `server/prisma/seed-courts.mjs` | `/admin/courts`, `CourtsManager.js`, `adminOperations` DAL/actions |
| **Slot Locking** | `docs/product/02-BUSINESS-LOGIC.md` | `BookingSlot`, `Booking` | `server/src/modules/bookings` | `web/src/app/(booking)/venues/[slug]/book` |
| **Admin Walk-Ins** | Product §6.5, API §10 | `Booking`, `BookingSlot`, `Payment` | `server/src/modules/bookings` (`admin-bookings.*`, booking services and repository) | `/admin/bookings`, `web/src/lib/dal/adminOperations.js`, and `web/src/lib/actions/adminOperations.js` |
| **Venue Pricing & Coupons** | Product §§4, 10.2, API §10, ADR-015 | `BasePrice`, `PricingRule`, `Coupon`, `CouponUsage`, `Booking.couponRejectionCode` | `server/src/modules/venues/admin-pricing.*`, `base-prices.js`, `coupons.js`, `pricing-rules.js`, `server/src/modules/bookings`, `server/scripts/create-promo-code.mjs` | `/admin/pricing`, `PricingManager`, `BaseRatesPanel`, `adminPricing` actions, `useBookingSelection`, `OrderSummary` |
| **Razorpay Payments**| `docs/integrations/02-PAYMENT-INTEGRATION.md`| `Payment` | `server/src/modules/payments` | `web/src/components/features/booking/BookingClient.js` |
| **Wallet Credits** | `docs/product/02-BUSINESS-LOGIC.md` | `WalletTransaction` | `server/src/modules/users` | `web/src/app/(dashboard)/dashboard/wallet` |
| **Customer Profile Update** | `docs/specs/02-API-SPECIFICATION.md` Section 4 | `User` | `server/src/modules/users` (`PATCH /users/me`) | `web/src/app/(dashboard)/dashboard/profile` + `web/src/lib/actions/auth.js` |
| **Dashboard navigation and account** | UI/UX §§3, 7, API §4 | `User`, `Booking`, `WalletTransaction`, `RewardInstance` | `users` overview, wallet balance and wallet transactions, `rewards` instances | `layout/DashboardShell.js`, `config/dashboard-navigation.js`, `features/dashboard/`, `lib/dal/account.js`, `lib/dal/wallet.js`, `lib/holdStorage.js` |
| **Customer Booking History** | Product §3.1 (UI/UX), API §4 | `Booking`, `BookingSlot`, `User` | `server/src/modules/users` (`GET /users/me/bookings`) | `/dashboard/bookings`, `lib/dal/bookings.js`, `lib/schemas/my-bookings.js`, `features/dashboard/bookings/BookingsView.js` |
| **Review Rating** | `docs/product/01-PROJECT-OVERVIEW.md` | `Review` | `server/src/modules/reviews` | `web/src/components/features/review` |
| **Admin rewards and notifications** | ADR-017, API sections 10–12 | `RewardMechanism`, `RewardInstance`, `NotificationSetting`, `Notification`, `AdminAuditEvent` | `rewards.routes.js`, `notifications.routes.js` under `/admin/venues/:venueId` | `/admin/rewards`, `/admin/notifications`, `rewardsAdmin` and `notificationsAdmin` actions |
| **Rewards Engine** | `docs/adrs/ADR-010-rewards-module.md` | `RewardMechanism`, `RewardInstance` | `server/src/modules/rewards` | `web/src/components/features/rewards` |
