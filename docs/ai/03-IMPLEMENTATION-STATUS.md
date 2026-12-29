# 03-IMPLEMENTATION-STATUS

> **Admin documentation verification (2026-12-28).** The protected guide covers 25 topics and 43 reviewed screenshots. Passed 131 frontend tests, 275 backend unit and injected-route tests, all 55 PostgreSQL tests on rerun, and all 15 integrated Chrome workflows. The final build also passed targeted role, search, image authorization and recovery, responsive dashboard, court, schedule and booking checks. Both lint suites, Prisma validation, the production build and private image tracing passed. See [ADR-018](../adrs/ADR-018-admin-documentation.md).

> **Admin workflows verification (2026-12-27).** Passed 275 backend unit and injected-route tests, 55 PostgreSQL tests, 127 frontend unit tests and all 15 Chrome workflows with the desktop audit enabled. Both lint suites, Prisma schema validation, the production build and OpenAPI-based Postman generation passed. Browser checks covered the admin pages and tabs at ten widths, keyboard navigation and focus restoration. The baseline and admin revision migration ran on an isolated schema with synthetic data. The temporary schema, restricted login and connection configuration were removed. See [ADR-017](../adrs/ADR-017-admin-workflows.md).

> **Dashboard cleanup and PostgreSQL verification (2026-12-24).** The shared Tailwind shell now lives in `web/src/components/layout/DashboardShell.js`. The header refresh control and left-edge accents were removed. The production build, lint, 275 backend unit and injected-route tests, 52 database tests, 122 frontend tests and 15 Chromium workflows passed. After consolidating booking pagination on a repeatable-read snapshot, six affected database tests passed with `--throw-deprecation`. The original concurrent-query warning was reproduced before the adapter change and was absent from the verification runs.

> **Dashboard verification (2026-12-24).** Passed 273 backend unit and injected-route tests, 51 PostgreSQL tests, 122 frontend unit tests and 15 Chromium workflows including the desktop audit. Both lint suites, Prisma validation and the production build passed. Chrome and Edge also passed the two responsive workflows across 13 authenticated destinations. The isolated scratch schema and temporary login were removed and their absence verified.

> **Development cleanup verification (2026-12-21).** The current source uses one consolidated baseline and transactional empty-schema initialization with read-only validation for populated state. The baseline passed catalog equivalence, scratch deployment and a no-op redeploy. All 253 backend unit/injected-route cases, 42 PostgreSQL cases, 116 frontend unit cases, and 11 desktop-enabled Chromium workflows passed. Backend/frontend lint, Prisma validation, client generation, OpenAPI/Postman generation and the production frontend build passed. The temporary scratch schema and login were removed. Following explicit approval, `pickleball_razorpay_dev` was reset in place, the verified baseline applied and the seed initialized. The post-reset catalog matched the rehearsal, reseeding changed no rows, and API readiness, booking availability, pricing and web smoke checks passed. Prior dated verification entries record earlier revisions.

> **Final review:** After strengthening scratch isolation to check effective column-level grants as well as table-level grants, the database-independent backend suite passed 254 cases and the frontend suite passed 116 cases. Both lint suites, Prisma validation, the production build and Postman regeneration passed. The updated isolation predicate was verified with a read-only PostgreSQL query against the existing restricted role.

> **Admin booking and overview validation (2026-12-21):** All 270 backend unit/injected-route tests, 49 PostgreSQL-backed tests, 117 frontend unit tests and 12 integrated Playwright workflows with the desktop audit enabled passed. Backend/frontend lint, Prisma validation and generation, production build, OpenAPI and Postman regeneration also passed. Browser verification used the installed Chrome browser, including overview metrics, API-error recovery, cancellation, customer wallet and booking history, and restored availability. The extended operations workflow exceeded its original 60-second test deadline on the first run. Its individual timeout was extended and the complete browser suite passed on the rerun. The synthetic-API smoke and visual inspection also passed. The authorized scratch schema and login used the existing PostgreSQL 18 instance, passed isolation and seed validation, and were removed after dependency and session checks. Temporary connection configuration and validation artifacts were removed.

This document tracks the actual implementation status of all features defined in the product specifications.

> **My Bookings pagination verification (2026-12-22):** All 272 backend unit/injected-route tests, 50 PostgreSQL-backed tests, 120 frontend unit tests and 13 integrated Chrome workflows with the desktop audit enabled passed. Both lint suites, Prisma validation and generation, the production build, OpenAPI coverage and Users Postman regeneration passed. The 29-booking customer workflow verified full-history traversal, filtered totals, owner isolation, navigation/refresh, loading and retry, mobile and desktop booking actions and reward indicators. Direct desktop and mobile inspection and keyboard pagination passed after widening the page-size selector, rebuilding and rerunning the entire browser suite. The authorized restricted scratch schema and temporary login were removed after dependency and session checks.

> **Final My Bookings pagination review (2026-12-22):** Pagination now reconciles metadata when matching rows change between reads and rejects malformed booking envelopes. Pending reward filtering reduces the badge lookup, and malformed reward responses leave booking history available. Login and onboarding preserve booking query parameters, and unsafe redirects with embedded tabs or newlines are rejected. All 273 backend unit/injected-route tests, 50 PostgreSQL-backed tests, 120 frontend tests, 13 desktop-enabled Chrome workflows, both lint suites, Prisma validation and generation, production build and Postman regeneration passed. The isolated review schema, role and temporary configuration were removed.

---

## 1. Feature Status Summary

Gap 10.1 is complete. The root confirmation host serves admin court, schedule, pricing, account, customer management, reward and delivery settings actions and customer profile saves. The admin browser suite passed before the customer rollout. The final verification passed 135 web unit tests, 276 backend unit and route tests, 62 PostgreSQL tests, 16 application browser tests and 10 public browser tests. Chromium exposed one polite, atomic confirmation per representative save. The owner waived the spoken screen-reader check.

The [feature audit](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md) tracks 31 outstanding items across deferred features, planned follow-up and operational checks. Gaps 4.4, 6.4, 9.2 and 10.1 are complete. Item 19 retains the checkout presentation work in Gap 6.3. The review backend and customer feedback flow remain available. Dynamic landing-page reviews and the admin moderation UI are deferred.

We classify codebase features using the following lifecycle states:
- **Built**: Fully implemented, unit/integration tested, and verified against design specifications.
- **Partial**: Core backend or database components are complete, but frontend UI views or validation logic remain pending.
- **Planned**: Described in specifications, but codebase structures do not yet exist.
- **Deferred**: Postponed for future development cycles.

| Feature Module | Status | Target Specification | Mapped Directory |
|---|---|---|---|
| Customer Auth (OTP) | **Built** | `docs/product/02-BUSINESS-LOGIC.md` | `server/src/modules/auth` + `web/src/components/features/auth` |
| Optimistic Proxy + Proactive Refresh | **Built** | `docs/product/03-UI-UX-SPECIFICATION.md` | `web/src/proxy.js` |
| Data Access Layer + Authz Boundary | **Built** | `docs/adrs/ADR-WEB-current-web-architecture.md` | `web/src/lib/dal` |
| Public Gallery | **Built** | [Frontend Gallery documentation](../../web/README.md#public-gallery) | `web/src/app/(marketing)/gallery` + `web/src/components/features/gallery` |
| Server Actions (mutations, route-independent) | **Built** | `docs/adrs/ADR-WEB-current-web-architecture.md` | `web/src/lib/actions` |
| Customer Profiles & Self-Service Update | **Built** | `docs/specs/02-API-SPECIFICATION.md` Section 4 | `server/src/modules/users` + `web/src/app/(dashboard)/dashboard/profile` |
| Customer Booking History & Pagination | **Built** | `docs/product/03-UI-UX-SPECIFICATION.md` §3.1, `docs/specs/02-API-SPECIFICATION.md` Section 4 | `server/src/modules/users` + `web/src/app/(dashboard)/dashboard/bookings` |
| Admin Authentication & Lifecycle | **Built** (live Resend verification pending) | `docs/product/02-BUSINESS-LOGIC.md` | `server/src/modules/auth` + `web/src/app/(auth)/admin` |
| Admin Documentation | **Built** | [ADR-018](../adrs/ADR-018-admin-documentation.md) | `web/src/app/(admin)/admin/documentation` + `web/src/lib/admin-documentation` |
| Scheduling & Hours | **Built** | `docs/product/02-BUSINESS-LOGIC.md` | `server/src/modules/venues` |
| Admin Court Management | **Built** | `docs/specs/02-API-SPECIFICATION.md` Section 10 | `server/src/modules/venues` + `web/src/app/(admin)/admin/courts` |
| Admin Walk-Ins | **Built** | `docs/specs/02-API-SPECIFICATION.md` Section 10 | `server/src/modules/bookings` + `web/src/app/(admin)/admin/bookings` |
| Admin Overview Analytics | **Built** | `docs/specs/02-API-SPECIFICATION.md` Section 10 | `server/src/modules/bookings/admin-overview.*` + `web/src/app/(admin)/admin/overview` |
| Admin Cancellation | **Built** | `docs/specs/02-API-SPECIFICATION.md` Section 10 | `server/src/modules/bookings` + `web/src/app/(admin)/admin/bookings` |
| Slot Locking Engine | **Built** | `docs/product/02-BUSINESS-LOGIC.md` | `server/src/modules/bookings` |
| Razorpay Checkout | **Implemented. Core Test Mode flows verified.** | [Payment integration](../integrations/02-PAYMENT-INTEGRATION.md) and [pending live checks](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md#4-outstanding-work-planned-follow-up-and-external-setup) | `server/src/modules/payments` |
| Online Booking PIN | **Implemented for confirmed online bookings. Court access integration deferred.** | [Booking confirmation](../product/03-UI-UX-SPECIFICATION.md#25-booking-confirmation-screen) and [deferred physical access, item 8](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md#4-outstanding-work-planned-follow-up-and-external-setup) | `server/src/modules/bookings` + `web/src/components/features/booking/BookingDetailView.js` |
| Wallet Transaction Logic | **Built** | `docs/product/02-BUSINESS-LOGIC.md` | `server/src/modules/users` |
| Reviews & Moderation | **Built (API and customer submission); deferred (dynamic public display and moderation UI)** | `docs/product/01-PROJECT-OVERVIEW.md` | `server/src/modules/reviews` |
| Reward Engine (Scratch Cards & Vouchers) | **Built** | `docs/adrs/ADR-010-rewards-module.md` | `server/src/modules/rewards` |
| Scheduled Notifications (Reminders + Review Requests) | **Built** (delivery pending Meta) | `docs/adrs/ADR-011-notifications-module.md` | `server/src/modules/notifications` |

---

## 2. Detailed Implementation Checklists

### 2.1 Customer Authentication & Onboarding (Built)
- [x] **OTP Dispatch Service**: Dispatches random 6-digit verification codes using Meta Business API calls. Configured inside `server/src/modules/auth/otp.provider.js`.
- [x] **Rate Limit Cooldowns**: Blocks subsequent OTP requests per phone for 30 seconds and shares a five-request-per-IP minute quota between send and verify. The default OTP TTL is five minutes (`OTP_TTL_SECONDS`).
- [x] **OTP Resend UI**: Both authentication flows call the actual OTP send API on resend, show the masked number and a wall-clock countdown, synchronize structured retry metadata, and provide loading, success and error feedback.
- [x] **OTP Supersession**: The latest customer OTP is the only eligible challenge. Phone advisory locks serialize issuance and consumption; a consumed latest code never reactivates an earlier code.
- [x] **Customer Session Contract**: OTP verification exposes only the customer role and `complete_onboarding` or `resume_booking`; the Server Action validates the response before issuing browser cookies. Admin access remains password-scoped (ADR-013).
- [x] **Customer Authentication Verification**: 271 backend tests (including PostgreSQL OTP concurrency and linked admin identity isolation), 112 frontend unit tests, lint, production build, and all 10 Chromium workflows with the desktop audit enabled passed on disposable PostgreSQL 16 (2026-12-18). Live WhatsApp delivery requires configured production provider verification.
- **Authentication UI scope adjustment verification** (2026-12-18): After the dedicated progress indicators and OTP return controls were withdrawn from scope, all 112 frontend unit tests, 37 focused backend authentication tests and 10 Chromium workflows passed. Lint and the production build passed. The browser regression checks assert the absence of the withdrawn controls and verify continued authentication and onboarding.
- [x] **Profile Creation**: Customer entries are auto-generated upon verifying OTP.
- [x] **In-Context Authentication**: Login modal holds consecutive slot parameter state variables.
- [x] **Onboarding Redirects**: Forces redirect to `/onboarding` if profile properties are missing.
- [x] **Token Rotation**: The access token is refreshed proactively in `web/src/proxy.js` before rendering and, as a fallback for authenticated Server Action calls, on a 401 inside `web/src/lib/dal/httpClient.js`. The singular effective `role` and separate `permissions` derive from `/users/me`; contextual assignments are exposed as `venue_roles`.
- [x] **Self-Service Profile Update**: Authenticated, onboarded customers update their own normalized name through `PATCH /users/me`. The transaction preserves an existing onboarding completion timestamp and returns the canonical profile used by `web/src/lib/dal/session.js`; `/dashboard/profile` exposes a dashboard-styled, responsive account form through the customer sidebar.
- [x] **Onboarding Signal Consistency**: Authentication and profile serialization derive `onboarding_complete` from the current `onboarding_completed_at` completion signal; protected onboarding routes require both a profile name and completion timestamp.
- [x] **Profile Update Verification**: Backend route, validation, authorization, service delegation, timestamp preservation, onboarding-state authorization, OpenAPI/Postman coverage, accessible dashboard composition, session refresh, and frontend route/schema coverage are tested in the users/OpenAPI suites and `web/tests/profile.test.js`.
- [x] **My Bookings**: Authenticated URL-backed `group`, `page`, `limit`, and `status` queries use the API's owner-scoped, filtered pagination metadata and survive login and onboarding redirects. The shared table renders the returned page with accurate navigation and result totals, loading, error, empty and out-of-range recovery. Booking metadata is validated at the DAL boundary, and each booking supplies its pending reward identifier. Review and reward actions remain available on later pages. All, Upcoming, Past and Cancelled use server-side filtering.

### 2.2 Admin Authentication & Management
- [x] **Email & Password Guards**: Persisted session method prevents OTP sessions from exercising venue admin privileges. Login, refresh, and protected API checks enforce credential and session state.
- [x] **Lockout Logic**: Ten consecutive invalid logins lock the credential for 30 minutes.
- [x] **Provisioning and Activation**: Venue super admins invite and resend in `/admin/users` via `POST /auth/admin/invitations`. The 72-hour link sets the first password and consumes the digest atomically.
- [x] **Password Recovery**: Generic queued request, one-hour purpose-specific token, and atomic password update and prior-session revocation. Both web screens are implemented.
- [x] **Forced Change**: Authoritative API and web guards restrict ordinary access until the password is changed. Change issues a replacement session and redirects to `/admin`.
- [x] **Local validation**: PostgreSQL migration/race and API tests, full regression suite, and production-build browser lifecycle with simulated email.
- [x] **Account management**: Venue-qualified directory, name/email/role editing, suspend/reactivate, unlock, forced reset and invitation revocation/withdrawal at `/admin/users`. Global changes are authorized across affected venues; admin-password sessions and stale tokens are revoked on sensitive transitions. Durable audit records commit alongside the changes.
- [x] **Customer management**: Venue-associated phone lookup and paginated booking/reward history; global wallet ledger and idempotent manual credits; unique replacement phone verified by a purpose-bound OTP challenge. All management writes enforce permissions and audit transactionally (ADR-016).
- [x] **Login UX**: Accessible password visibility control and actual lockout expiry formatted in IST from the backend timestamp.
- [x] **Management validation**: 265 backend tests, 109 frontend unit tests, lint, production build and all eight Chromium workflows with desktop audit enabled passed on disposable PostgreSQL 16 (2026-12-18). Includes populated migration, invitation races, cross-venue permissions, ledger/audit rollback and OTP delivery failure recovery.
- [ ] **Live mail verification**: Configure the verified Resend sender and run an authorized provider delivery check.

### 2.3 Booking & Scheduling Engine (Built)
- [x] **Hours Template Manager**: Venue-scoped template create, edit and activation, plus daily exception create, edit and delete at `/admin/schedule` with `edit_schedule`. The editor requires an explicit scope and supports full-day closures, modified hours and timed closures. From defaults to venue-local today. All dates clears the range and retains the court filter.
- [x] **Court Management**: Venue-scoped GET/PATCH with `manage_courts`, editable court name, nullable surface and operational status at `/admin/courts`. Stale revisions and active customer commitments return conflicts. Venue and booking row locks protect closure from reservation and payment races. Initialized seed validation preserves court identity and managed fields.
- [x] **Venue, court and schedule verification (2026-12-19)**: After the final implementation review, 287 backend tests, 114 frontend unit tests, lint, production build and all 11 Chromium workflows with the desktop audit enabled passed on disposable PostgreSQL 18. The suite verifies court/date filtering and invalid filter recovery, cross-venue authorization, concurrent edits, reservation and payment races, live court metadata, failed availability refresh recovery, large court inventories and legacy seed preservation. All existing migrations and the seed entrypoint succeeded, and the Admin Operations Postman collection was regenerated.
- [x] **Slot Grid Generator**: Applies hours and timed exceptions, venue-local rollover, and time-interval occupancy to public and operator availability in the Venues service.
- [x] **PostgreSQL Hold Lock**: Reservations use a shared venue lock for calendar validation, the partial unique index and a GiST interval exclusion constraint.
- [x] **Expiry Daemon**: The sweeper, payment path, and competing reservation path use the same booking expiry and wallet restoration routine. Initiated provider payments remain available for late reconciliation.
- [x] **Admin Bookings**: Venue list and filters, server-quoted cash walk-ins, idempotent reservation creation and transactional booking cancellation with availability refresh.
- [x] **Admin Overview**: Venue-scoped snapshot of successful capture-cohort revenue net of processed refunds plus cash, court-minute utilization, active holds, court grid and daily activity; automatic authorized venue selection and loading/error states.
- [x] **Session-Range Slot Selection (web)**: All slot-grid clicks run through the pure `reduceSlotClick` reducer (`web/src/lib/bookingEngine.js`) — one shared time range mirrored across every selected court (asymmetric selections are unrepresentable), jump-fill to a distant slot with auto-selected intermediates, and proactive 12-slot / 8-court session caps mirroring the backend Joi validators. Shared-availability start times (`getSharedAvailableSlotTimes`) render an accent-border highlight on slots open across all courts.
- [x] **Commit-on-Confirm Checkout & Hybrid Persistence (web)**: Nothing is reserved during review; `checkoutBookingAction` runs hold → waiver → initiate-payment in one server pass at the final Confirm & Pay click (`runCheckout` in `web/src/lib/services/checkout.js`). `/venues/[slug]/book` uses the **Hybrid Persistence Architecture**: selected dates sync to URL search params (`?date=YYYY-MM-DD`) for deep-linking and SSR pre-fetching in `BookPage`; draft court selections, time ranges, and coupons persist in `sessionStorage` (`pb:draft:${venueId}`, version: 1, 2-hour TTL) with live availability intersection on mount; active holds persist under `pb:hold:${venueId}`. `useCountdown` drives the live 10-minute payment countdown, allowing reloads and checkout dismissal to resume payment (`confirmHeldBookingAction`). Expiry releases local state and returns the user to the grid.

### 2.4 Payments & Webhooks (Core Test Mode flows verified)
- [x] **Order creation**. One order per booking with a durable receipt, guarded wallet reservation, and recoverable order creation.
- [x] **Razorpay verification**. Owner-authenticated checkout signature and captured amount checks. Signed raw-body webhooks enter a durable queue.
- [x] **Checkout recovery**. The Standard Checkout modal resumes the same order and loads booking status from the API after submission.
- [x] **Unapplied capture recovery**. The scheduler and reconciliation command share the same durable processing path for late captures and exceptional refunds.

### 2.5 Wallet & Cancellations

- [x] **Wallet balance and ledger**. `User.walletCredits` and `wallet_transactions` record internal credits.
- [x] **Checkout reservation**. An open order keeps its wallet allocation across payment attempts until the hold ends or settles.
- [x] **Admin workflows**. Booking list and Walk-in booking use separate tabs. Overview links filter booked sessions and live holds. Calendar, pricing and reward edits use observed revisions. See ADR-017.
- [x] **Facility-initiated cancellation**. Venue-scoped pre-start cancellation of confirmed and walk-in bookings enforces booking and global credit authority, changes all slot states, credits the recorded settlement (including redeemed wallet funds), voids booking notifications and writes the ledger and audit atomically. Matching submissions replay. The admin interface confirms and refreshes the operation. Automatic cancellation notices remain deferred.

### 2.6 Reviews (API and customer review page built)
- [x] **Review Submission API**: `POST /reviews` records a 1–5 rating and optional comment for the caller's own **completed** booking; enforces ownership, completion, and one-review-per-booking (unique `booking_id`).
- [x] **Public Venue Listing**: `GET /reviews?venue_id=` returns published reviews (newest first) plus an aggregate rating summary, paginated.
- [x] **Owner Self-Lookup**: `GET /reviews/me?booking_id=` returns the caller's own review for a booking.
- [x] **Moderation Listing**: `GET /reviews/moderation?venue_id=` returns all reviews (published + unpublished) with reviewer/booking detail, gated by the `manage_bookings` venue permission.
- [x] **Moderation Action**: `PATCH /reviews/:reviewId` publishes/unpublishes a review; authorization resolved in the service against the review's own `venue_id`.
- [x] **Review Page Lifecycle (web)**: `/review/[bookingId]` resolves its state server-side via `web/src/lib/services/reviewStatus.js` (sibling of `bookingStatus.js`) — sign-in gate with `?next=` restoration, onboarding redirect, ownership/eligibility guards, already-reviewed submitted state, and the form (with real court/venue/session context from the booking) only when submittable. Own review read via `getMyBookingReview` in `web/src/lib/dal/reviews.js`.
- [x] **Tests**: `tests/unit/reviews-service.test.js` and `tests/integration/review-routes.test.js` (server); `web/tests/review.test.js` (lifecycle state machine + review normalizer); OpenAPI + Postman coverage.
- [ ] **Photo Uploads**: `photo_url` reserved in schema; awaiting Cloudflare R2 integration. (*Deferred*)
- [ ] **Database-backed landing reviews and moderation UI**: Deferred together. Existing public-listing and moderation APIs are available.

### 2.7 Rewards (Built)
- [x] **Atomic Issuance**. The bookings repository issues eligible rewards in the same transaction as online capture, wallet confirmation, and admin walk-ins. The `(booking_id, mechanism_id)` unique constraint prevents duplicate issuance.
- [x] **Weighted Prize Draw**: Server-side cumulative-probability draw over `config.prizes` at issuance; the outcome and a frozen `config_snapshot` are stored and never serialized to the client until reveal.
- [x] **Reveal API**: `POST /rewards/instances/:id/reveal` validates ownership (404), pending status (409 `REWARD_ALREADY_REVEALED`), and expiry (410 `REWARD_EXPIRED`, with lazy expiry for sweeper lag). A status-guarded `updateMany` makes concurrent reveals first-wins.
- [x] **Voucher Fulfillment**: Prizes are external offer vouchers (`no_prize` | `voucher` — never wallet credits, per ADR-010). At reveal, a unique `RWD-XXXXXXXX` code and `validity_days` redemption window are stamped atomically in the reveal transaction.
- [x] **Staff-Tracked Redemption**: `POST /admin/venues/:venueId/reward-instances/:id/redemption` (`manage_bookings`) marks a voucher redeemed; the `redeemed_at IS NULL` guard prevents double-honoring. Errors: `VOUCHER_NOT_REDEEMABLE`, `VOUCHER_ALREADY_REDEEMED`, `VOUCHER_EXPIRED`.
- [x] **Mechanism Management API**: `GET/POST /admin/venues/:venueId/reward-mechanisms` + `PATCH /admin/venues/:venueId/reward-mechanisms/:id` gated by `edit_pricing`; probability and prize validation in `rewards.validators.js` and merged validity-window checks in the service. A sample scratch-card mechanism ships **active** in `prisma/seed.mjs`, so the flow works end-to-end after seeding.
- [x] **Moderation Listing**: `GET /admin/venues/:venueId/reward-instances` (`manage_bookings`) with status/mechanism/voucher-code/redeemed filters, paginated; `POST /admin/venues/:venueId/reward-instances/:id/expiration` for manual expiry.
- [x] **Expiry Sweeper**: `sweep-expired-reward-instances` scheduler job (`server/src/server.js`) backed by a partial index on pending instances.
- [x] **Overlay Reveal UI (web)**: `RewardExperience` (`web/src/components/features/rewards/`) owns the flow — on the booking-confirmation page the scratch overlay auto-presents once (~650ms after arrival; bottom sheet on mobile, centered dialog on desktop; top-right close icon, Escape/backdrop close, focus trap via `useOverlay`); closed unscratched, a tappable foil teaser card persists in the right panel above the map and reopens the overlay. The overlay is projected under `document.body` via the shared SSR-safe `Portal` component (`web/src/components/shared/Portal.js`) so no ancestor CSS containment context (transform/overflow/contain) can clip or misposition the fixed-position dialog. The scratch surface (`RewardReveal`) is payment-app-grade: painted canvas foil (gradient, diagonal pattern, sparkles, "SCRATCH & WIN" plate, sheen sweep), interpolated `destination-out` strokes with coalesced pointer events, ~55% coverage auto-clear with a foil fade-out, haptic ticks (`navigator.vibrate`), and a `canvas-confetti` burst on wins (`disableForReducedMotion`, dynamically imported). The gesture is cosmetic — an explicit "Reveal without scratching" button serves keyboard/AT/reduced-motion users, and the outcome is always the server's pre-computed fact.
- [x] **My Rewards Page (web)**: `/dashboard/rewards` groups instances into "Ready to Scratch" (foil teaser cards opening the same scratch overlay) and Past (won with live voucher state / no-prize / expired) per UX spec §3.3; the "🎁 Scratch Card waiting!" badge on My Bookings links here.
- [x] **Admin Rewards Panel (web)**: `/admin/rewards` accepts `manage_bookings` or `edit_pricing` at the venue. Redemption Desk and Issued Rewards require `manage_bookings` for voucher lookup, redemption, search, filtering and expiry. Reward configuration requires `edit_pricing` for scratch-card prize pools, probability validation, pause and activation.
- [x] **Scratch-Card Mechanism Configuration**: `rewardMechanismSchema` configures `type: "scratch_card"` and the mechanism editor shows the experience field.
- [x] **Tests**: `tests/unit/rewards-service.test.js` and `tests/integration/reward-routes.test.js` (server); `web/tests/rewards.test.js` (normalizers, mechanism-editor schema, date helpers); OpenAPI + Postman coverage.
- [ ] **WhatsApp Reward Notification**: Deferred with the rest of marketing messaging. (*Deferred*)

### 2.8 Promotions & Coupons (Built)
- [x] **Checkout Discounting**: Positive flat or percentage savings are applied before tax. Preview returns typed coupon failures and marks guest savings as provisional. Both customer and walk-in checkout recheck the quote when committing the booking.
- [x] **Promo Code Provisioning Tool**: `npm run promo:create` from `server/` shares validated creation with the pricing service and can provision platform-wide coupons.
- [x] **Admin Pricing**: Venue-scoped pricing routes require `edit_pricing`. `/admin/pricing` manages per-slot base rates, price adjustments and coupons. The pricing-only preview uses the shared booking engine. Rate edits check revisions and write an audit event. The unified adjustment form derives the existing rule type and supports inactive saves. Rule deletion checks the venue permission and revision and audits the previous definition. See [ADR-015](../adrs/ADR-015-venue-pricing-and-coupon-redemption.md).
- [x] **Usage Enforcement**: Online and cash confirmation check both caps under a coupon row lock. A unique `booking_id` protects the usage ledger from retries. An unapplied capture rejected for coupon eligibility follows the existing refund flow.

### 2.9 Scheduled Notifications (Built — delivery pending Meta)
Implements the T-24h/T-2h reminders and post-session review requests of `docs/product/02-BUSINESS-LOGIC.md` §8 (ADR-011).
- [x] **PostgreSQL Outbox + In-Process Dispatcher**: A `notifications` table (idempotency `UNIQUE(booking_id, type)`, `(status, scheduled_for)` index) is the outbox; the existing `core/scheduler.js` runs a `dispatch-due-notifications` job that claims due rows atomically (`scheduled → sending`), re-checks booking eligibility at dispatch time, retries with backoff, and dead-letters at `maxAttempts`. No BullMQ/pg-boss, no Redis — see ADR-011 for why.
- [x] **Planner Injected at Confirm**: A `notificationPlanner` service is injected into the bookings repository and runs inside online capture and wallet confirmation, plus admin walk-ins, scheduling reminder (`reminder_t24`, `reminder_t2h` from the session-start UTC) and review (`review_request` at session-end UTC) rows atomically. Phantom/force-expired payments schedule nothing; duplicate confirms are absorbed by the unique constraint.
- [x] **Eligibility Re-check at Dispatch**: Reminders send while `confirmed|walk_in`, `skipped` if the session already ended, `cancelled` if voided; the review request sends only once `completed` (released back to `scheduled` while the completion sweeper catches up, giving up after a 48h max delay). Booking cancellation voids scheduled/claimed rows transactionally; the dispatcher reads the claim again before transport and guards retry transitions against voided rows.
- [x] **Transport Abstraction (Dry-Run by Default)**: `notifications.transport.js` generalizes the OTP-provider pattern — dry-run (log + `provider: 'dry_run'`) until `NOTIFICATIONS_TRANSPORT_MODE=live` and the four approved templates are configured, then POSTs the utility template to the Meta Graph API. Scheduling/business logic never call the transport directly.
- [x] **Manual Credit Notification**: A `wallet_credit_issued` outbox row uniquely references the ledger entry and commits with manual credit issuance. Dispatch checks verified recipient phone, sends amount and balance, and reports interrupted delivery with unknown outcome for review.
- [x] **Review Link**: The review request carries the absolute link `${FRONTEND_BASE_URL}/review/{bookingId}` (the existing owner-verified review page).
- [x] **Admin Toggles + API**: `GET/PATCH /admin/venues/:venueId/notification-settings` (`manage_venues`) upsert per-venue `reminders_enabled` / `review_requests_enabled` (both default off; a `notification_settings` row is seeded off). `GET /admin/venues/:venueId/notifications` (`manage_bookings`) is the paginated dispatch log + per-status summary.
- [x] **Notifications UI**. `/admin/notifications` shows activity with status and type filters, simulation and provider acceptance labels, attempts and timestamps. Delivery settings shows the actual transport mode and two switches.
- [x] **Config + Validation**: `notifications` config section in `env.js` (transport mode, template names/languages, max attempts, dispatch limit); production build validation requires the WhatsApp credentials + all four templates when `NOTIFICATIONS_TRANSPORT_MODE=live`.
- [x] **Tests**: `tests/unit/notifications-{time,transport,planner,service}.test.js`, `tests/integration/notifications-routes.test.js`, `tests/database/notifications-booking-confirm.test.js` (schedules on genuine confirm, is idempotent and respects toggles), dispatcher wiring in `tests/unit/scheduler-services.test.js`, and `web/tests/notifications.test.js` (normalizers + schemas). OpenAPI + Postman coverage.
- [ ] **Live Meta WhatsApp Delivery**: Awaits Meta credentials, approved `reminder_t24`/`reminder_t2h`/`review_request`/`wallet_credit_issued` templates, `NOTIFICATIONS_TRANSPORT_MODE=live`, and enabling booking notification toggles. (*Pending activation and authorized live verification*)
- [ ] **Admin "Retry" for Dead-Lettered Rows**: A failed notification stays queryable in the log; flipping `failed → scheduled` to retry manually is a follow-up, not core scope. (*Follow-up*)

---

## 3. Specification-to-Code Divergences

The implemented architecture is recorded in the current ADRs and product specifications. These entries describe current routing, authentication and reward decisions.

1. **Query-String Destination Redirects**:
   - *Specification*: `03-UI-UX-SPECIFICATION.md` does not specify redirection behaviors for users returning to the checkout booking process from onboarding screens.
   - *Codebase Reality*: The edge router handles onboarding routing dynamically by checking search queries `?next=/booking`. It redirects users back to checkout after onboarding is completed.
2. **JWT Identity-Only Claims**:
   - *Specification*: Permissions are resolved from database-query rules.
   - *Codebase Reality*: The JWT contains identity and session claims only; role and permission data are resolved from trusted database state at request time. Authentication responses expose a singular effective `role`, separate `permissions`, and (for `/users/me`) contextual `venue_roles` without placing authorization data in the token.
3. **Venue-scoped reward management**
   - ADR-017 aligns the venue-scoped administrative reward and notification routes with the calendar and pricing APIs.
4. **Voucher-only reward prizes** — ADR-010 and Business Logic §12.5 define the current `no_prize`/voucher model. Reveal atomically issues a voucher code and validity window when applicable, and authorized staff record redemption.
5. **Reward reveal overlay** — The current UI specification describes one overlay in booking confirmation and My Rewards. The server controls the outcome; the scratch animation is cosmetic.
