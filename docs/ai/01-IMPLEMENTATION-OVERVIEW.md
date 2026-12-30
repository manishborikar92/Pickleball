# 01-IMPLEMENTATION-OVERVIEW

This document provides a comprehensive implementation snapshot of the Pickleball court booking platform, outlining the system's runtime architecture, data flows, core components, and external integrations.

---

## 1. High-Level System Architecture & Component Roles

The platform is divided into two primary execution boundaries designed for security, performance, and low-latency client interaction:

### A. Next.js 16 Frontend (`web/`)
- **App Router with Cache Components**: Route groups organized by concern — `(marketing)` for static/cached public pages, `(booking)` for dynamic booking flow, `(auth)` for authentication, `(dashboard)` for customer views, and `(admin)` for admin dashboards. Cache Components (`"use cache"`) enabled for the landing page, sitemap, and the venue read in the Data Access Layer (`cacheTag('venue:<slug>')`). Partial Prerendering (PPR) for dashboard and admin pages.
- **Dashboards**: Both route groups share the responsive shell and original theme. The customer overview reads bounded booking previews, holds, counts and balance. History groups, ledger entries, rewards and notification logs use server pagination. Venue authorization remains enforced by the API.
- **Live court metadata**: The booking page uses `getLiveVenue()` for court metadata and operational status. The admin overview resolves an authorized active venue and reads its courts, effective grid, activity and metrics from the venue-scoped overview API. Court management reads revisioned records through the administrative DAL. Successful saves refresh `/admin/courts` and invalidate the tagged venue cache.
- **Optimistic Proxy + Proactive Refresh**: The `proxy.js` performs optimistic cookie-presence checks, coarse redirects, and **proactive token refresh** at the network edge — when the access token is expired but a refresh token is present, it refreshes before the render runs and forwards the fresh cookies. `lib/dal/httpClient.js` is a stateless transport that additionally performs refresh-on-401 for authenticated calls invoked from Server Actions.
- **Data Access Layer & Authorization Boundary**: Reads flow through `lib/dal/*`; interactive operator queries such as account filtering and customer lookup call the server-only DAL through validated Server Actions. `lib/dal/session.js` `verifySession()` (memoized with React `cache()`) is the authorization boundary — it reads cookies, calls `/users/me`, and derives role/permissions from that authoritative response. Pages call `requireRouteAccess()`/`requireUser()` with the real path; mutation Server Actions live in route-independent `lib/actions/*` (including the customer profile action) and validate (Zod) + authorize before calling the backend. No global client-side `AuthProvider` or `AuthContext` — public pages ship zero auth JavaScript.
- **Client State Preservation**: Designed as a single-scroll interface under `/venues/[slug]/book`. State variables (such as active slot arrays, selected dates, and venue identifiers) are maintained in React state. Authentication is requested via an in-context bottom-sheet modal rather than full-page redirects, preventing selection state loss during logins.
- **Customer OTP UI**: Dedicated login and checkout use `useCustomerOtp()` with the existing authentication Server Actions and shared OTP step. Phone numbers are masked in the OTP prompt; resend requests synchronize a wall-clock countdown with the server's 30-second resend cooldown. Dedicated onboarding collects the customer's name. OTP sessions always have the effective customer role, including for identities with venue admin assignments.
- **Checkout completion**. The Standard Checkout handler calls an authenticated Server Action and opens the booking detail. Verified capture controls fulfillment.

### B. Express Backend (`server/`)
- **Domain-Driven Architecture**: Backend routes, validators (Joi), services, and repositories are encapsulated under modular domain folders in `server/src/modules/` (e.g., `auth`, `users`).
- **Administrative navigation**. The venue assignment determines visible tabs. The page loads the selected panel and uses the shared venue DAL for administrative reads and actions. ADR-017 covers configuration revisions, transaction-level audit events and booking groups.
- **Administrator documentation**. The protected guide at `/admin/documentation` filters topics and screenshots by venue permissions before rendering. Search runs locally on the permitted index. The Next.js image handler verifies the session and topic access again. See [ADR-018](../adrs/ADR-018-admin-documentation.md).
- **Administrative identity management**: Venue-qualified account and customer APIs use current admin-password sessions, database permissions, scoped queries and transactional audit events. Global wallet/phone/credential changes require authority across associated venues (ADR-016). The operator UI uses server-only `adminVenueRequest()` through validated Server Actions.
- **Administrative booking operations**: The venue-scoped overview uses a repeatable-read snapshot and the effective calendar for reporting. Cancellation takes the shared venue and booking locks. Slot state changes, applicable wallet credit, notification voiding and the administrative audit record commit together.
- **Prisma PostgreSQL client**: Interacts with the database via Prisma client models. Database indexing and model associations (e.g., mapping user permissions contextualized to venue roles) are managed dynamically through the Prisma ORM.

---

## 2. High-Level Runtime Flows

### 2.1 The Booking & Slot Locking Sequence
When a customer attempts to secure a court booking, the system coordinates availability lookups, lock holds, and payment routing:

```
[Customer Client]       [Next.js Proxy]          [Express API]         [PostgreSQL DB]
        │                       │                      │                      │
        │ 1. Query Availability │                      │                      │
        ├──────────────────────>│                      │                      │
        │                       │ 2. Forward Request   │                      │
        │                       ├─────────────────────>│                      │
        │                       │                      │ 3. Query Active Holds│
        │                       │                      │    & Scheduled Slots │
        │                       │                      ├─────────────────────>│
        │                       │                      │ 4. Return Slot States│
        │                       │                      │<─────────────────────┤
        │                       │ 5. Return JSON Data  │                      │
        │                       │<─────────────────────┤                      │
        │ 6. Render Availability│                      │                      │
        │<──────────────────────┤                      │                      │
        │                       │                      │                      │
        │ 7. Tap Slot (Hold)    │                      │                      │
        ├──────────────────────>│                      │                      │
        │                       │ 8. Acquire Slot Hold │                      │
        │                       ├─────────────────────>│                      │
        │                       │                      │ 9. Write Slot Hold   │
        │                       │                      │    (Atomic DB Trans) │
        │                       │                      ├─────────────────────>│
        │                       │                      │ 10. Confirm Unique   │
        │                       │                      │     Constraint Success
        │                       │                      │<─────────────────────┤
        │                       │ 11. Return Hold Data │                      │
        │                       │<─────────────────────┤                      │
        │ 12. Open Checkout View│                      │                      │
        │<──────────────────────┤                      │                      │
        │                       │                      │                      │
```

1. **Availability Generation**: The venue calendar applies weekly hours and daily exceptions, then marks intervals occupied by confirmed bookings, active holds, and walk-ins. Customer availability includes venue closure, per-court effective hours and schedule status, and public reason codes. The booking page consumes the same date-bound snapshot on initial render and date refresh. The admin editor validates modified hours against each affected court's slot duration inside the venue edit lock.
2. **Atomic Hold Acquisition**: When slots are requested, the Express backend writes booking slot instances in a single database transaction. Concurrency safety is enforced by a PostgreSQL partial unique index:
   `CREATE UNIQUE INDEX "booking_slots_no_double_book" ON "booking_slots" ("court_id", "slot_date", "slot_start_time") WHERE "status" IN ('pending_payment', 'confirmed', 'walk_in');`
   The GiST exclusion constraint also rejects different-start overlaps. Reservation writes verify the current calendar under a shared venue lock, while calendar edits take the conflicting lock. See [ADR-014](../adrs/ADR-014-admin-calendar-consistency.md).
   Court status updates use the same edit lock and synchronize with relevant pending booking locks before checking active commitments. Offline courts are excluded from availability until explicitly reactivated. Reactivation requires a valid base rate and retains schedules and Date Exceptions.
   Pricing operators can set a positive per-slot base rate and preview adjustments and tax for any local start time. The booking engine prices customer and cash quotes. Existing holds retain their stored amounts.
   Coupon redemption uses a separate coupon row lock during confirmation. Usage records, booking state, and related payment and outbox entries commit together. See [ADR-015](../adrs/ADR-015-venue-pricing-and-coupon-redemption.md).
   If any slot is already locked in an active state, the transaction fails, and the system reports the conflicting units. If free, a temporary hold is written (status `pending_payment` with a 10-minute TTL).
3. **Session Verification**: The Next.js proxy checks cookie presence, refreshes an expired access token proactively at the edge, and redirects unauthenticated users; `lib/dal/httpClient.js` additionally refreshes on a 401 for authenticated Server Action calls. If the user is not logged in during checkout, the client opens the bottom-sheet AuthModal.

---

## 3. Security & Access Control (RBAC)

- **Cookie Rotation Strategy**: Session state is backed by database-driven refresh token rotation. The access token is short-lived (15 minutes), and the refresh token is rotated on every silent refresh. Refresh happens proactively in `proxy.js` at the edge and, as a fallback, on a 401 inside `lib/dal/httpClient.js` (which can set cookies from a Server Action context).
- **Contextual Access Control**: Roles are scoped to venues using join tables (`VenueUserRole`). A user can be a "Manager" at Venue A and a "Customer" at Venue B. Authorization is enforced at the Data Access Layer (`lib/dal/session.js`): protected **pages** call `requireRouteAccess()` with the real path (fail-closed for unmapped protected routes), owned-resource reads perform ownership checks, and every mutation action re-verifies the session — the singular effective `role` and separate `permissions` are derived from the authoritative `/users/me` response, while contextual assignments remain in `venue_roles`; client cookies are only optimistic hints.
- **Payload Validation Gating**: All HTTP inputs are checked against strict Joi validation schemas in the routing controller layer before reaching service logic.

---

## 4. Integration Boundaries

- **WhatsApp Cloud API (OTP & Scheduled Notifications)**: Connects directly to Meta's WhatsApp Business API. OTP delivery handles customer authentication. Scheduled notifications (T-24h/T-2h reminders, post-session review requests) use a PostgreSQL-backed outbox driven by the existing in-process scheduler (`dispatch-due-notifications` job) and run in dry-run mode until Meta templates are configured (ADR-011).
- **Razorpay Standard Checkout**. The API uses native REST and a persisted receipt for each booking order. Checkout and webhook signatures use independent secrets. Durable webhook and refund records support reconciliation.
- **Media storage**: Court images and the public Gallery's photos and videos are served from static assets in `web/public`. Cloudflare R2, dynamic court image uploads and review photo uploads are deferred; the schema retains the optional image URL fields.

---

## 5. Architectural Tradeoffs & Constraints

- **Concurrent Refresh Handling**: The 10-second grace window is derived from persisted token revocation timestamps, successor references and active session state. Multi-instance deployment requires verification of refresh behavior and shared rate limiting.
- **PostgreSQL Session Storage Write Volume**: Authenticated requests check persisted session state. Refresh rotation writes token history on refresh requests. Optional Redis integration remains deferred pending observed scaling needs.
