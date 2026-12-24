# Documented Feature Implementation Audit and End-User Gap Analysis — Pickleball Platform

> **Scope and Consolidation Notice:**  
> This document is the single authoritative audit and gap analysis for the Pickleball platform. It consolidates the previously separate end-user gap analysis, repository-wide documented feature implementation audit, and admin booking, schedule, and user-management gap inventory into one verified source of truth.  
>  
> Every item reported below traces explicitly to `.md` or `.txt` specification files in [`README.md`](../../README.md), [`llms.txt`](../../llms.txt), `docs/`, [`server/README.md`](../../server/README.md), and [`web/README.md`](../../web/README.md), cross-referenced against the current implementation in `server/` and `web/`.

---

## 1. Summary Inventory Counts

| Classification | Count | Scope Notes |
|---|---:|---|
| **Total Documented Requirements Reviewed** | **74** | Explicit requirements across all reviewed `.md`/`.txt` specifications, ADRs, integration docs, plans, and prior audit baselines |
| **Fully Implemented (Excluded from Active Gap Count)** | **48** | Includes completed Gaps 1.1–1.3, 2.1, 2.3, 3.1–3.2, 4.1–4.3, 5.1–5.3 and 6.4 (server-backed pagination), recorded below for traceability |
| **Remaining Implementation Gaps (Active Scope)** | **0** | All retained implementation gaps are complete |
| **Explicitly Deferred / Planned / External Ops** | **25** | Original 17 follow-up and operational items plus eight gaps deferred by the approved scope reconciliation |
| **Withdrawn from Product Scope** | **1** | Gap 2.2 was withdrawn by product decision. |

---

## 2. Prior Audit Consolidation and Status Corrections

### 2.1 Excluded Complete or Non-Applicable Items
The following items carried in earlier audit documents were verified as complete (or explicitly outside workflow scope) and excluded from the active gap list:
1. **Shared Court Selection Slot Intersection Highlighting** — Implemented in [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js), [`useBookingSelection.js`](../../web/src/hooks/useBookingSelection.js), and `getSharedAvailableSlotTimes` (tested in [`core.test.js`](../../web/tests/core.test.js)).
2. **Prevention of Asymmetric Multi-Court Selections in UI** — Implemented via `reduceSlotClick` and `buildBookingSelectionPayload` symmetry validation (tested in [`core.test.js`](../../web/tests/core.test.js)).
3. **10-Minute Hold Countdown Timer and Commit-on-Confirm Hold Persistence** — Implemented in [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), and [`useCountdown.js`](../../web/src/hooks/useCountdown.js).
4. **Same-Order Payment Retry** — Implemented in [`payments.service.js`](../../server/src/modules/payments/payments.service.js#L330-L342) and [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L312-L415).
5. **Admin Forced Password Change Flow** — Implemented across [`auth.routes.js`](../../server/src/modules/auth/auth.routes.js#L55-L56), `requireAdminSession`, [`AdminLifecycleForm.js`](../../web/src/components/features/auth/AdminLifecycleForm.js), and [`session.js`](../../web/src/lib/dal/session.js).
6. **Customer Self-Service Profile Update (`PATCH /users/me` and `/dashboard/profile`)** — Implemented across [`users.routes.js`](../../server/src/modules/users/users.routes.js#L24), [`users.service.js`](../../server/src/modules/users/users.service.js#L6-L8), [`ProfileForm.js`](../../web/src/components/features/auth/ProfileForm.js), and [`profile/page.js`](../../web/src/app/(dashboard)/dashboard/profile/page.js).
7. **Reward Engine Mechanism (`scratch_card`, Voucher Fulfillment, Overlay Reveal)** — Implemented across [`rewards.service.js`](../../server/src/modules/rewards/rewards.service.js), [`RewardExperience.js`](../../web/src/components/features/rewards/RewardExperience.js), [`RewardReveal.js`](../../web/src/components/features/rewards/RewardReveal.js), [`RewardsView.js`](../../web/src/components/features/rewards/RewardsView.js), and [`RewardsManager.js`](../../web/src/components/features/admin/RewardsManager.js).
8. **Online Booking PIN Generation and Owner Display** — Implemented in [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js#L79-L82) and [`BookingDetailView.js`](../../web/src/components/features/booking/BookingDetailView.js); physical smart-lock and door access integration remains explicitly **Deferred** (see Section 4).
9. **Scheduled WhatsApp Reminders (`T-24h`/`T-2h`) and Post-Session Review Request Infrastructure** — Scheduler, outbox, transport abstraction, and `/admin/settings` controls are implemented in [`notifications.planner.js`](../../server/src/modules/notifications/notifications.planner.js), [`notifications.service.js`](../../server/src/modules/notifications/notifications.service.js), and [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js); only external Meta configuration remains (see Section 4).
10. **Permanently Deleting Operating-Hours Templates** — Documented in [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§10.1) and [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) (§10) as supporting deactivation (`is_active: false`) rather than permanent template deletion (confirmed in [`admin-calendar.routes.js`](../../server/src/modules/venues/admin-calendar.routes.js#L34-L45), where only daily exceptions expose `DELETE`). Excluded as non-gap.

### 2.2 Corrections Made to Prior Audit Assessments
* **Admin Booking Slots and Schedule Management status:** The `court_id` exception filter is implemented (Gap 3.1). Venue-qualified force cancellation and block release are implemented (Gaps 4.2 and 4.3).
* **Promotions and pricing status:** Gaps 5.1–5.3 are implemented. Venue managers can manage coupons and pricing rules, and checkout records coupon usage with both redemption limits enforced. See Section 3.5.
* **Admin Overview implementation details:** [`web/src/lib/dal/admin.js`](../../web/src/lib/dal/admin.js) requests the authorized venue's live overview snapshot, rendered by [`AdminOverview.js`](../../web/src/components/features/admin/AdminOverview.js) (Gap 4.1).
* **Admin force-cancellation endpoint path:** `POST /admin/venues/:venueId/bookings/:id/cancel` follows the venue-scoped administrative API contract (Gap 4.2).
* **Playwright E2E scope:** [`web/e2e/`](../../web/e2e) now includes nine specs, including `customer-auth`, `my-bookings`, `admin-pricing`, `admin-courts`, `admin-overview` and `admin-operations`. All 13 workflows passed with the desktop audit enabled, alongside the backend and frontend `node:test` suites.

---

## 3. Feature Implementation Register

The approved current scope is complete, including Gap 6.4 (server-backed pagination). Gaps 3.1, 3.2 and 4.1–4.3 are implemented. Eight existing gaps, including 6.1–6.3, are deferred in Section 4.

### 3.1 Admin Authentication and User Management

#### Gap 1.1: Admin Account Directory, Role/Status Controls, and Invitation Revocation/Withdrawal — Complete
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§2.5 *Account Deactivation / Suspension*), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Admin Account Management*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#admin-account-management) (§10 *Admin Account Management*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain B `admin_credentials`, `admin_lifecycle_tokens`), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md).
* **Documented requirement:** Operators with `manage_courts` / Super Admin rights must be able to list invited/active admin accounts with status (`GET /admin/accounts`), update admin name/email/venue role (`PATCH /admin/accounts/:id`), suspend (revoking active sessions), re-activate, unlock locked accounts early, force password reset (`POST /admin/accounts/:id/{suspend,activate,unlock,force-password-reset}`), and revoke or withdraw pending invitations.
* **Current implementation status:** **Complete**.
* **Existing implementation:** [`admin-accounts.routes.js`](../../server/src/modules/auth/admin-accounts.routes.js), [`admin-accounts.service.js`](../../server/src/modules/auth/admin-accounts.service.js), and [`AdminAccountsManager.js`](../../web/src/components/features/admin/AdminAccountsManager.js) implement all eight venue-qualified operations, including transactionally audited lifecycle changes, invitation revocation/withdrawal and session invalidation. ADR-016 records the approved API design.
* **Remaining gap:** None for local implementation. Production Resend setup and coordinated migration remain operational checks (Section 4).
* **Dependencies / relevant areas:** `server/src/modules/auth/`, [`routes/index.js`](../../server/src/routes/index.js), [`schema.prisma`](../../server/prisma/schema.prisma), `web/src/app/(admin)/admin/users/`, [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js).
* **Priority / severity:** **Resolved** — Administrative controls are available in `/admin/users`.

#### Gap 1.2: Admin Customer Lookup, History Viewing, Manual Credits, and Phone Update — Complete
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#103-basic-admin-reporting-launch) (§10.3), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§7.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Users*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#user-management) (§10 *User Management*).
* **Documented requirement:** Authorized admins must be able to search customers by phone (`GET /admin/users` — `manage_bookings`), inspect booking history (`GET /admin/users/:id/bookings`), wallet ledger (`GET /admin/users/:id/wallet` — `issue_credits`), and reward instances (`GET /admin/users/:id/rewards` — `manage_bookings`), manually issue wallet credits (`POST /admin/users/:id/credits` — `issue_credits`), and update a customer's phone number with uniqueness validation (`PATCH /admin/users/:id/phone` — `manage_courts`).
* **Current implementation status:** **Complete**.
* **Existing implementation:** [`admin-users.routes.js`](../../server/src/modules/users/admin-users.routes.js), [`admin-users.service.js`](../../server/src/modules/users/admin-users.service.js), and [`CustomerManager.js`](../../web/src/components/features/admin/CustomerManager.js) implement venue-scoped lookup/history, global wallet authorization, idempotent manual credits with ledger/audit/notification, and purpose-bound replacement-phone verification. The `admin-user-management` integration and migration tests exercise the workflows.
* **Remaining gap:** None for local implementation. Live WhatsApp OTP and credit template delivery require provider configuration.
* **Dependencies / relevant areas:** `server/src/modules/users/`, `server/src/modules/rewards/`, [`routes/index.js`](../../server/src/routes/index.js), [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js).
* **Priority / severity:** **Resolved** — Venue operators have the documented customer support controls subject to their permissions.

#### Gap 1.3: Admin Login Password Show/Hide Toggle and Lockout Expiry Timestamp — Complete
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§6.1 *Admin Login Page — Layout & Behaviour*).
* **Documented requirement:** Password input on `/admin/login` must include a show/hide toggle; `ACCOUNT_LOCKED` must display `"Account locked due to too many failed attempts. Try again at [time]."` using the backend's `locked_until` value.
* **Current implementation status:** **Complete**.
* **Existing implementation:** [`AdminLoginForm.js`](../../web/src/components/features/auth/AdminLoginForm.js) implements the accessible visibility toggle; [`admin-lockout.js`](../../web/src/lib/admin-lockout.js) formats the API's `locked_until` timestamp in IST for `signInAdminAction`.
* **Remaining gap:** None.
* **Dependencies / relevant areas:** [`AdminLoginForm.js`](../../web/src/components/features/auth/AdminLoginForm.js), [`web/src/lib/actions/auth.js`](../../web/src/lib/actions/auth.js).
* **Priority / severity:** **Resolved** — Login interface reflects the documented behavior.

---

### 3.2 Customer Authentication UI and Spec Alignment

#### Gap 2.1: OTP Resend Action Wiring, 30-Second Countdown, and Masked Phone Display — Complete
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.3 Step 2 *OTP Entry*), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.7 *Dedicated Login Page*).
* **Documented requirement:** The OTP screen must display a masked phone number (example `"Sent to +91 XXXXX 43210"`, last 5 national digits visible) and a `"Resend Code"` control governed by a 30-second countdown that actually triggers `POST /auth/otp/send`.
* **Current implementation status:** **Complete**.
* **Existing implementation:** [`OtpForm.js`](../../web/src/components/features/auth/steps/OtpForm.js) masks the phone and renders the countdown and resend state. Both flows use [`useCustomerOtp.js`](../../web/src/hooks/useCustomerOtp.js) to send OTPs through Server Actions, guard competing requests and synchronize server retry metadata. [`auth.service.js`](../../server/src/modules/auth/auth.service.js) enforces the approved 30-second cooldown and verifies only the newest unused code under a phone lock. The [Chromium customer auth suite](../../web/e2e/customer-auth.spec.js) and [PostgreSQL OTP test](../../server/tests/database/customer-otp.test.js) cover resend, failure recovery, checkout dismissal and database concurrency.
* **Remaining gap:** None for local implementation. Live WhatsApp delivery requires the configured provider.
* **Dependencies / relevant areas:** [`OtpForm.js`](../../web/src/components/features/auth/steps/OtpForm.js), [`CustomerLoginForm.js`](../../web/src/components/features/auth/CustomerLoginForm.js), [`CustomerCheckoutAuthGate.js`](../../web/src/components/features/auth/CustomerCheckoutAuthGate.js).
* **Priority / severity:** **Resolved** — Both customer authentication flows support actual resend with synchronized cooldown.

#### Gap 2.2: Dedicated Authentication Progress and OTP Return Controls — Withdrawn from Product Scope
* **Scope decision:** Dedicated login and onboarding progress displays and OTP-to-phone navigation were deliberately removed from the UI and product specification (§2.7 and §2.8). The authentication and onboarding workflows are covered by the remaining requirements.
* **Current implementation status:** **Withdrawn from scope** (excluded from both implemented and active gap counts).

#### Gap 2.3: `POST /auth/otp/verify` `admin_dashboard` Precedence Rule Conflict — Complete
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§2.2) and [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) (§2), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§2.8) and [`ADR-013`](../adrs/ADR-013-admin-account-lifecycle.md).
* **Documented requirement:** The approved ADR-013 decision requires customer-scoped OTP sessions and admin-password authentication for administrative access, including when the identity has linked admin assignments.
* **Current implementation status:** **Complete**.
* **Existing implementation:** [`auth.service.js`](../../server/src/modules/auth/auth.service.js) creates a `customer_otp` session with the customer role and onboarding-dependent `next_step`. The verification Server Action validates the customer response before writing cookies. Business logic, API and UI specifications remove the obsolete OTP admin-dashboard branch. OpenAPI and generated Postman contracts describe the customer-specific response, and [`admin-lifecycle.test.js`](../../server/tests/database/admin-lifecycle.test.js) verifies linked-identity isolation.
* **Remaining gap:** None.
* **Dependencies / relevant areas:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md), [`auth.service.js`](../../server/src/modules/auth/auth.service.js).
* **Priority / severity:** **Resolved** — Specifications and implementation agree on password-scoped administrative access.

---

### 3.3 Venue, Courts, and Scheduling

#### Gap 3.1: Admin Daily Exceptions Court Filter (`court_id`) in Schedule UI
* **Source documentation references:** [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#schedule-management) (§10 *Schedule Management*).
* **Documented requirement:** Daily schedule exceptions list filters (`from`, `to`, `court_id`, `page`, `limit`) must allow operators on `/admin/schedule` to filter daily exceptions by court as well as date range.
* **Current implementation status:** **Implemented.**
* **Existing implementation:** [`admin-calendar.routes.js`](../../server/src/modules/venues/admin-calendar.routes.js) and [`admin-calendar.service.js`](../../server/src/modules/venues/admin-calendar.service.js) accept `court_id`. [`ScheduleManager.js`](../../web/src/components/features/admin/ScheduleManager.js) exposes `From`, `Through` and `Court`. The schedule page validates and forwards the filter and preserves it across pagination and refresh.
* **Remaining gap:** None.
* **Dependencies / relevant areas:** [`ScheduleManager.js`](../../web/src/components/features/admin/ScheduleManager.js), [`admin/schedule/page.js`](../../web/src/app/(admin)/admin/schedule/page.js), [`admin-operations.js`](../../web/src/lib/schemas/admin-operations.js).
* **Priority / severity:** **Resolved.**

#### Gap 3.2: Admin Court Details, Surface, and Status Management API and UI
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Courts*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#courts) (Domain A `courts`), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#court-management) (§10 *Court Management*).
* **Documented requirement:** Authorized admins (`manage_courts` — `super_admin`) must be able to edit court details (name and surface type) and operational status (`active`, `maintenance`, `offline`) via REST API and `/admin/courts`. Image upload and replacement are deferred under Gap 9.1; static court images remain in use.
* **Current implementation status:** **Implemented.**
* **Existing implementation:** [`admin-courts.routes.js`](../../server/src/modules/venues/admin-courts.routes.js) exposes venue-qualified court GET and PATCH routes. [`admin-courts.service.js`](../../server/src/modules/venues/admin-courts.service.js) enforces authorization, booking conflicts and revision checks within the venue lock, synchronizing with pending booking confirmation. [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js) provides the editor via validated Server Actions and the administrative DAL. [`seed-courts.mjs`](../../server/prisma/seed-courts.mjs) preserves court identity and operator-managed fields. The existing Prisma schema is reused.
* **Remaining gap:** None for metadata and status management. Image replacement is tracked under Gap 9.1.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js), `web/src/app/(admin)/admin/courts/`.
* **Priority / severity:** **Resolved.**

#### Gap 3.3: Admin Venue Settings API and UI (`PATCH /venues/:id` — Rollover, Advance Window, Tax Rate, Contact Info) — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§3.3, §4.2), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Settings*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain A `venues`).
* **Documented requirement:** Authorized admins (`manage_venues` — `super_admin`) can update venue-level operational settings including `rollover_time`, `advance_booking_days`, `tax_rate`, and facility contact information via REST API (`PATCH /venues/:id`) and `/admin/settings`.
* **Current implementation status:** **Partially implemented** *(`/admin/settings` exists for WhatsApp notification toggles only; venue configuration fields cannot be edited via API or UI)*. Operator-editable venue configuration is deferred for the single-venue launch.
* **Existing implementation:** [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js) and [`notifications.routes.js`](../../server/src/modules/notifications/notifications.routes.js) implement `GET/PATCH /notifications/settings` and notification logs. `venues` schema holds `rolloverTime`, `advanceBookingDays`, `phone`, `secondaryPhone`, `email`, while tax rate is read strictly from `BOOKING_TAX_RATE` in [`env.js`](../../server/src/config/env.js). [`venues.routes.js`](../../server/src/modules/venues/venues.routes.js) has no `PATCH` route.
* **Remaining gap:** Backend `PATCH /venues/:id` endpoint (and tax rate persistence if configurable per venue beyond `BOOKING_TAX_RATE` env), cache tag invalidation (`venue:<slug>`), and venue configuration form section on `/admin/settings`.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`schema.prisma`](../../server/prisma/schema.prisma), [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js).
* **Priority / severity:** **Medium** — Currently requires DB edits or server env restarts to change rollover time, advance window, or contact info.

---

### 3.4 Admin Bookings and Overview Analytics

#### Gap 4.1: Admin Overview Dashboard Live Revenue, Utilization, Pending Holds, and Today's Activity API — Implemented
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#103-basic-admin-reporting-launch) (§10.3–10.3.1), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Overview / Home*).
* **Documented requirement:** Overview dashboard displays a live court slot grid / activity view for today, pending bookings count, today's revenue derived from `payments` (`gateway = 'razorpay'`, `status = 'success'`, minus processed refunds — plus cash if applicable), and utilization metrics.
* **Current implementation status:** **Implemented**.
* **Existing implementation:** `GET /admin/venues/:venueId/overview` returns the venue-local capture-cohort revenue with cash and processed refunds, court-minute utilization, active holds, court inventory, grid and stored daily activity using a repeatable-read snapshot. [`web/src/lib/dal/admin.js`](../../web/src/lib/dal/admin.js) preserves authorized active venue selection and [`AdminOverview.js`](../../web/src/components/features/admin/AdminOverview.js) renders the live data.
* **Validation:** PostgreSQL-backed reporting tests, venue isolation, authorized venue fallback, empty analytics, and overview API-error recovery passed in the database and integrated browser suites.
* **Dependencies / relevant areas:** `server/src/modules/bookings/`, `server/src/modules/payments/`, [`web/src/lib/dal/admin.js`](../../web/src/lib/dal/admin.js), [`AdminOverview.js`](../../web/src/components/features/admin/AdminOverview.js).
* **Priority / severity:** **High** — Launch operational reporting screen.

#### Gap 4.2: Admin Force-Cancellation and Wallet Credit Issuance — Implemented
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§7.2–7.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Bookings*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#booking-management) (§10 *Booking Management*), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md), [`02-PAYMENT-INTEGRATION.md`](../integrations/02-PAYMENT-INTEGRATION.md).
* **Documented requirement:** Administrators with `manage_bookings` and `issue_credits` (including global wallet authority) can force-cancel an upcoming confirmed/walk-in booking strictly before its local session start time. The parent and child slots transition to `cancelled` with the settled wallet credit, ledger, notification voiding and audit in one transaction. Completed bookings are terminal and automatic cancellation notices are deferred under Gap 8.1.
* **Current implementation status:** **Implemented**.
* **Existing implementation:** [`admin-bookings.routes.js`](../../server/src/modules/bookings/admin-bookings.routes.js) mounts the venue-qualified cancellation endpoint. The booking repository locks the reservation and wallet, checks settlement and cutoff, credits the settled value and records idempotent cancellation. [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js) provides permission-aware confirmation and feedback.
* **Validation:** PostgreSQL-backed concurrent cancellation, wallet settlement, replay, failure rollback and notification tests passed. Integrated browser cancellation and customer wallet/history checks passed.
* **Dependencies / relevant areas:** `server/src/modules/bookings/`, `server/src/modules/users/`, `server/src/modules/notifications/`, [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js).
* **Priority / severity:** **High** — Essential operational workflow for weather/maintenance closures at an outdoor facility.

#### Gap 4.3: Admin Release of Saved Court Blocks (`admin_block`) — Implemented
* **Source documentation references:** Prior admin booking/schedule operational gap review; underlying admin block contract in [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§6.4), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#booking-management) (§10 `POST /admin/venues/:venueId/bookings/block`), and [`ADR-014`](../adrs/ADR-014-admin-calendar-consistency.md#decision).
* **Documented requirement:** Authorized admins must be able to release an existing saved court block (`admin_block`) at their venue, updating both the booking and its `booking_slots` together so slots return to public availability.
* **Current implementation status:** **Implemented**.
* **Existing implementation:** `POST /admin/venues/:venueId/bookings/:id/release` locks the venue booking and transitions the active block and all child slots to `cancelled` before session end, with an audit record. [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js) provides confirmation, feedback and availability refresh.
* **Validation:** PostgreSQL-backed release, duplicate rejection and restored availability tests passed. The integrated browser release workflow passed.
* **Dependencies / relevant areas:** [`admin-bookings.routes.js`](../../server/src/modules/bookings/admin-bookings.routes.js), [`bookings.service.js`](../../server/src/modules/bookings/bookings.service.js), [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js), [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js).
* **Priority / severity:** **Medium** — Operational release of created court blocks.

---

### 3.5 Promotions, Coupons, and Dynamic Pricing

#### Gap 5.1: Admin Coupon Management REST API and `/admin/pricing` UI
* **Source documentation references:** [Business rules §10.2](../product/02-BUSINESS-LOGIC.md#102-pricing-management), [Pricing API](../specs/02-API-SPECIFICATION.md#pricing-management), [ADR-015](../adrs/ADR-015-venue-pricing-and-coupon-redemption.md).
* **Current implementation status:** **Implemented.** `GET/POST /admin/venues/:venueId/coupons` and `PATCH /admin/venues/:venueId/coupons/:id` require `edit_pricing` at the path venue. `/admin/pricing` lists, creates, edits, activates, and deactivates venue-owned coupons. `npm run promo:create` from `server/` shares the creation service and supports platform-wide coupons.
* **Verification:** [Management API tests](../../server/tests/database/admin-pricing.test.js) and [browser workflow](../../web/e2e/admin-pricing.spec.js).

#### Gap 5.2: Admin Dynamic Pricing Rules REST API and `/admin/pricing` UI
* **Source documentation references:** [Business rules §10.2](../product/02-BUSINESS-LOGIC.md#102-pricing-management), [Pricing API](../specs/02-API-SPECIFICATION.md#pricing-management), [Rule schema](../specs/01-DATABASE-SCHEMA.md#pricing_rules).
* **Current implementation status:** **Implemented.** The venue-scoped rule API and `/admin/pricing` manage time modifiers, court modifiers, and flash sales, including numeric priority and activation. Rule writes validate JSON and court ownership. The existing evaluator applies active matching rules in descending priority.
* **Verification:** [Management and price regression tests](../../server/tests/database/admin-pricing.test.js) and [browser workflow](../../web/e2e/admin-pricing.spec.js).

#### Gap 5.3: Coupon Usage Tracking (`coupon_usages`), Usage Cap Enforcement, and Invalid Coupon Error Handling
* **Source documentation references:** [Business rules §4.2](../product/02-BUSINESS-LOGIC.md#42-calculation-sequence-per-unit), [Coupon usage schema](../specs/01-DATABASE-SCHEMA.md#coupon_usages), [API errors §13](../specs/02-API-SPECIFICATION.md#13-error-response-format), [Implementation status](../ai/03-IMPLEMENTATION-STATUS.md#28-promotions--coupons-built).
* **Documented requirement:** The backend must reject unknown/inactive/wrong-venue coupons with `400 COUPON_INVALID`, enforce `max_uses_total` and `max_uses_per_phone` caps returning `400 COUPON_LIMIT_REACHED`, and insert a `coupon_usages` record (`coupon_id, booking_id, user_id, phone, used_at`) upon booking confirmation.
* **Current implementation status:** **Implemented.** Preview and confirmation report coupon errors, and wallet, Razorpay and cash bookings commit usage in their booking transaction. The coupon row lock serializes both caps, and the unique booking ID protects the usage ledger from duplicate rows. Captures rejected for eligibility enter refund processing. The booking summary distinguishes provisional savings, applied discounts, and errors.
* **Verification:** [Redemption, contention and replay tests](../../server/tests/database/coupon-redemption.test.js), [migration upgrade test](../../server/tests/database/coupon-redemption-constraints.test.js), and [browser workflow](../../web/e2e/admin-pricing.spec.js).

---

### 3.6 Customer Booking, Checkout, and Dashboard UI

#### Gap 6.1: Checkout Wallet Credit Toggle — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§5.2 Step 4), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.2 Section 5) and [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** When an authenticated customer has `wallet_balance > 0`, the booking summary and checkout confirmation step must include a **wallet credit toggle** allowing them to choose whether to apply wallet credits (`use_wallet_credits: true|false`).
* **Current implementation status:** **Deferred** *(backend supports optional `use_wallet_credits`; frontend auto-applies credits unconditionally without a toggle)*.
* **Existing implementation:** Backend [`bookings.validators.js`](../../server/src/modules/bookings/bookings.validators.js#L27-L29) accepts `use_wallet_credits` (default `false`). Frontend [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L331-L334) hardcodes `useWalletCredits: true`, and [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js) / [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js) subtract `walletBalance` without a switch control.
* **Deferred work:** Add wallet credit toggle state and UI control in `OrderSummary` and `AuthFlow` when `walletBalance > 0`, passing that boolean into `checkoutBookingAction` / `confirmHeldBookingAction`.
* **Dependencies / relevant areas:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), [`bookingEngine.js`](../../web/src/lib/bookingEngine.js).
* **Priority / severity:** **Medium** — Users cannot opt out of spending wallet credits on a given booking.

#### Gap 6.2: Two-Checkbox Mandatory Waiver UI with Explicit Time Confirmation — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§5.2 Step 4), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§6.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** Checkout must present **two separate mandatory checkboxes**: (1) explicit booking-time confirmation (`"I confirm my booking is for [full time string] and understand it is non-refundable."`) and (2) Terms & Liability Waiver acceptance (`"I accept the Terms & Conditions and Liability Waiver."`).
* **Current implementation status:** **Deferred** *(backend validates both `time_acknowledged` and `policy_accepted`; frontend renders a single combined checkbox)*.
* **Existing implementation:** [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js) renders one `<WaiverCheckbox>` that sets both `{ time: v, policy: v }`, without including the full session date/time string in the confirmation checkbox copy.
* **Deferred work:** Split `AuthFlow.js` waiver into two independent checkboxes, rendering the full human-readable booking time string inside checkbox 1.
* **Dependencies / relevant areas:** [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js).
* **Priority / severity:** **Low–Medium** — AM/PM confirmation safety & legal UX compliance with §6.3 / §2.4.

#### Gap 6.3: Booking Summary Collapsible Per-Unit Breakdown, Calendar Picker Icon, and Court Toggle Cards — Deferred
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.2 Sections 2–5), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** Booking page specifies (a) a calendar icon opening a full-date picker on the date strip (§2.2 #2), (b) court selection cards with checkboxes/toggles above the slot grid (§2.2 #3), and (c) a collapsible per-unit price breakdown in Summary & Checkout (§2.2 #5, §2.4).
* **Current implementation status:** **Deferred**. The approved scope retains the existing functional booking selection and summary; the additional presentation enhancements are deferred.
* **Existing implementation:** [`DatePicker.js`](../../web/src/components/features/booking/DatePicker.js#L27-L31) defines a `CalendarButton` gated on `onCalendarOpen`, which [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L469-L473) never passes. [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js#L15) notes `"All courts are always visible — no court toggle or filter needed."` [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js) and [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js) display per-court subtotals, whereas `units` returned by `normalizePricePreviewResponse` in [`normalizers.js`](../../web/src/lib/normalizers.js) are not rendered in a collapsible per-slot list.
* **Deferred work:** Add collapsible per-slot unit price breakdown in summary/checkout; decide/implement calendar popup trigger and court toggle cards if still desired by product spec.
* **Dependencies / relevant areas:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`DatePicker.js`](../../web/src/components/features/booking/DatePicker.js), [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js).
* **Priority / severity:** **Low** — Intentional or minor UI simplifications relative to early §2.2 wireframes.

#### Gap 6.4: My Bookings Upcoming / Past / Cancelled Grouping and Full Pagination — Implemented (Pagination)
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§3.1 *My Bookings*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) (§4 `GET /users/me/bookings`).
* **Documented requirement:** My Bookings provides access to the customer's booking history through server-backed `status`, `page`, and `limit` query params on `GET /users/me/bookings`. Separate Upcoming, Past and Cancelled grouping is deferred as a presentation enhancement.
* **Current implementation status:** **Implemented** for server-backed pagination and the existing status filter.
* **Existing implementation:** Backend [`users.repository.js`](../../server/src/modules/users/users.repository.js) implements owner-scoped, status-filtered pagination with deterministic ordering and an empty result for out-of-range pages. Frontend [`getUserBookings`](../../web/src/lib/dal/bookings.js) forwards `status`, `page` and `limit` and returns booking summaries with pagination metadata. [`BookingsView`](../../web/src/components/features/dashboard/DashboardViews.js) renders the returned page and server total with the existing status controls, rows-per-page selector, loading, error and empty states. The page URL preserves filter and pagination state and corrects out-of-range requests. Reward and review actions remain available across pages.
* **Deferred work:** Separate Upcoming, Past and Cancelled presentation grouping.
* **Dependencies / relevant areas:** [`web/src/lib/dal/bookings.js`](../../web/src/lib/dal/bookings.js), [`DashboardViews.js`](../../web/src/components/features/dashboard/DashboardViews.js), [`dashboard/bookings/page.js`](../../web/src/app/(dashboard)/dashboard/bookings/page.js).
* **Priority / severity:** **Resolved** — Customers with more than 20 bookings can navigate the full history, including filtered results.

---

### 3.7 Reviews and Landing Page

#### Gap 7.1: Landing Page Player Reviews Sourced from Database (`reviews` Table) — Deferred
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.1 #5 *Player Reviews*).
* **Documented requirement:** The landing page's Player Reviews section must display star ratings and quoted review cards **sourced from the `reviews` table (`is_published = true`)**.
* **Current implementation status:** **Missing** *(hardcoded static mock data; the published-review API is available)*. Dynamic public review publication is deferred together with Gap 7.2. Verify any static testimonials before public launch.
* **Existing implementation:** [`reviews.routes.js`](../../server/src/modules/reviews/reviews.routes.js) exposes `GET /api/v1/reviews?venue_id=` returning published reviews and aggregate rating summary. [`ReviewsSection.js`](../../web/src/components/features/landing/ReviewsSection.js) hardcodes 6 static placeholder testimonials.
* **Remaining gap:** Resolve the venue's real identifier through the active venue API, add a public-review DAL read using the published-review endpoint, and pass the results to `ReviewsSection` with graceful empty and error states.
* **Dependencies / relevant areas:** [`ReviewsSection.js`](../../web/src/components/features/landing/ReviewsSection.js), [`(marketing)/page.js`](../../web/src/app/(marketing)/page.js), [`web/src/lib/dal/reviews.js`](../../web/src/lib/dal/reviews.js), `server/src/modules/reviews/`.
* **Priority / severity:** **Medium** — User-submitted reviews currently never surface on the public marketing landing page.

#### Gap 7.2: Admin Review Moderation UI (`GET /reviews/moderation`, `PATCH /reviews/:reviewId`) — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§11.2), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) (§9), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md).
* **Documented requirement:** Authorized staff (`manage_bookings`) can view all published/unpublished reviews and suppress/publish reviews (`is_published`).
* **Current implementation status:** **Partially implemented** *(backend moderation APIs are complete; no frontend admin UI exists)*. The UI is deferred together with dynamic public review publication; the existing protected APIs remain available.
* **Existing implementation:** [`reviews.routes.js`](../../server/src/modules/reviews/reviews.routes.js) and [`reviews.service.js`](../../server/src/modules/reviews/reviews.service.js#L106-L150) implement `GET /reviews/moderation` and `PATCH /reviews/:reviewId`. `web/src/components/features/admin/` and `web/src/app/(admin)/` contain zero review moderation pages or panels (`AdminShell.js:8-17` links only to overview, bookings, schedule, pricing, rewards, courts, users, settings).
* **Remaining gap:** Frontend DAL/actions and an admin review moderation view (e.g., tab or panel under `/admin/`) calling `GET /reviews/moderation` and `PATCH /reviews/:reviewId`.
* **Dependencies / relevant areas:** `server/src/modules/reviews/`, `web/src/app/(admin)/`, `web/src/components/features/admin/`.
* **Priority / severity:** **Medium** — Moderation currently requires direct API calls; impact rises once landing-page reviews pull from DB (Gap 7.1).

---

### 3.8 Transactional Notifications (WhatsApp Outbound Types)

#### Gap 8.1: Additional Immediate and Event-Driven Utility WhatsApp Notifications — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§7.2 step 5), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§8 *Automated Notification Matrix*), [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md#L112-L121) (§4.1), vs. [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§5.2 line 491), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§6.1 line 536), and [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.5).
* **Deferred scope:** Additional utility messages for booking confirmation (T=0), force-majeure cancellation, late-capture refunds and cancellation-related wallet credits. Existing manual wallet-credit notifications, scheduled reminders, review requests and OTP delivery are retained for live setup.
* **Current implementation status:** **Partially implemented** *(manual credit event is built; the additional event types are deferred)*.
* **Existing implementation:** [`notifications.constants.js`](../../server/src/modules/notifications/notifications.constants.js) includes `wallet_credit_issued`. Manual credit issuance writes its unique outbox row atomically with the balance, ledger and audit event; the dispatcher uses the verified phone and utility template.
* **Remaining gap (deferred):** Add outbox types/handlers and approved WhatsApp templates for the additional events after current-scope activation. Gap 4.2 cancellation and credit handling are implemented independently.
* **Dependencies / relevant areas:** `server/src/modules/notifications/`, `server/src/modules/bookings/`, `server/src/modules/payments/`, [`schema.prisma`](../../server/prisma/schema.prisma) (`NotificationType` enum).
* **Priority / severity:** **Medium** — Scheduled reminders & review requests exist, but instant WhatsApp receipts and cancellation/refund notices do not.

---

### 3.9 Media Storage

#### Gap 9.1: Cloudflare R2 Object Storage and Upload APIs for Court Cover Images — Deferred
* **Source documentation references:** [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) (§3 Stack, §4.4 Integration Points), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain A `courts.cover_image_url`).
* **Documented requirement:** Cloudflare R2 integration (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`) for storing and serving court cover images (`courts.cover_image_url`). *(Review photo upload `reviews.photo_url` is separately documented as explicitly Deferred.)*
* **Current implementation status:** **Missing** *(database column `coverImageUrl` exists; no R2 client, env validation, or upload endpoints exist; court images currently live as static files in `web/public/court-*.png`)*. The approved scope defers storage integration and dynamic uploads.
* **Existing implementation:** `courts.coverImageUrl` exists in [`schema.prisma`](../../server/prisma/schema.prisma) and is mapped in [`normalizers.js`](../../web/src/lib/normalizers.js). [`env.js`](../../server/src/config/env.js) does not read `R2_*` variables and `server/src/` has no R2 storage helper or upload routes.
* **Remaining gap:** R2 storage client, presigned URL or upload APIs for admin court cover image updates (paired with Gap 3.2), and R2 configuration/secrets.
* **Dependencies / relevant areas:** [`env.js`](../../server/src/config/env.js), `server/src/modules/venues/`, [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js).
* **Priority / severity:** **Low–Medium** — Static court assets currently serve `web/public/court-*.png`, so launch landing/booking pages render without R2 until admins edit court images dynamically.

---

## 4. Explicitly Deferred, Planned Follow-Up, and External Setup

These **25** items are documented as **Deferred**, **Planned Follow-Up**, or **Pending External Setup**. The eight scope deferrals are retained in Section 3 for traceability and counted here.

| # | Area | Feature / Requirement | Documented Classification | Source Documentation | Codebase Reality |
|---|---|---|---|---|---|
| 1 | **Notifications / OTP** | Live Meta WhatsApp Delivery and Approved Templates (authentication, `reminder_t24`, `reminder_t2h`, `review_request`, `wallet_credit_issued`) | Pending Activation of Existing Integration | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`ADR-011`](../adrs/ADR-011-notifications-module.md), [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) | OTP provider and replacement-phone verification built; scheduler, outbox, transport and settings built. Authorize live test recipients, configure credentials and approved templates, enable OTP production mode and notification live mode individually, then verify delivery. |
| 2 | **Admin Auth** | Verified Resend Sender Domain and Authorized Live Delivery Check (`ADMIN_AUTH_EMAIL_MODE=resend`) | Pending Verification of Existing Integration | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.2, [`ADR-013`](../adrs/ADR-013-admin-account-lifecycle.md) | Outbox/worker complete and E2E-tested with simulated email. Resend is configured locally; live sender and delivery verification remain pending. |
| 3 | **Payments** | Live Razorpay Production Keys, Live UPI Device Verification, and Provider `refund.failed` Verification | Pending External Setup / Live Verification | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md) §2, [`02-PAYMENT-INTEGRATION.md`](../integrations/02-PAYMENT-INTEGRATION.md), [`04-RAZORPAY-TEST-SETUP.md`](../integrations/04-RAZORPAY-TEST-SETUP.md), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.4 | Core checkout, webhook queue, reconciliation & auto-refund verified in Razorpay Test Mode (capture, dismissal, failure/retry, webhook recovery, PIN, reward reveal, automatic late-capture refund); live production credentials/deploy, physical-device live UPI behavior & provider-generated `refund.failed` unverified |
| 4 | **Notifications** | WhatsApp Webhook Verification Handshake (`GET /webhooks/whatsapp`), Inbound Support Webhook, and Support Inbox | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §8, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §2.4 #6 & §5.3 | No `/webhooks/whatsapp` route in [`routes/index.js`](../../server/src/routes/index.js) |
| 5 | **Notifications / Compliance** | WhatsApp Marketing Messages (Flash Sales, Loyalty Reward Notification) and DPDP Marketing Opt-In/Opt-Out Tracking | Explicitly Deferred | [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §8, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §4.1 & §6.1–6.2, [`ADR-010`](../adrs/ADR-010-rewards-module.md), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.7 | No marketing dispatcher or marketing opt-in schema/controls |
| 6 | **Authentication** | SMS Fallback for OTP Delivery | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §5.5 | [`otp.provider.js`](../../server/src/modules/auth/otp.provider.js) supports WhatsApp Cloud API or console/test mode only |
| 7 | **Notifications** | Admin Manual Retry Action for Dead-Lettered Notifications (`failed → scheduled`) | Planned Follow-Up | [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.9 | [`notifications.routes.js`](../../server/src/modules/notifications/notifications.routes.js) & [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js) provide read-only log inspection only |
| 8 | **Access Control** | Smart-Lock and Physical Door Access Validation for `access_pin` | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain D, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §2.5 | Four-digit PIN is stored on confirmation and displayed to owner while confirmed; no physical lock integration |
| 9 | **Payments** | Nightly Razorpay Settlement Report Fetch and Discrepancy Reconciliation Job | Explicitly Deferred (at ~50+ daily tx) | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2 | `reconcile-razorpay` reconciles unpaid orders/webhooks/refunds, not settlement reports |
| 10 | **Reviews / Media** | Review Selfie Photo Upload (`reviews.photo_url` R2 Upload UI and Endpoint) | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2–3, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §11.2, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §2.10, [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) §9 | Column exists in schema; [`ReviewForm.js`](../../web/src/components/features/review/ReviewForm.js) omits photo upload UI |
| 11 | **Availability** | Real-Time Slot State Sync (WebSockets / Server-Sent Events) | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2–3, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §5 | Concurrency uses atomic hold validation (`SLOTS_UNAVAILABLE` on conflict) |
| 12 | **Infrastructure / Scaling** | Redis-Backed Sessions, Multi-Instance Refresh Verification, and Distributed Rate Limiting | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §1.4, [`ADR-002`](../adrs/ADR-002-refresh-token-sessions.md), [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) §4.1–4.2 | PostgreSQL stores sessions and the revocation/successor metadata used for concurrent refresh grace handling |
| 13 | **Multi-Tenancy** | Multi-Venue Operational Layer, Admin Venue Switcher, and Slug-Keyed Static Venue Fallbacks | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §1–2 & §4.2, [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain B, [Web architecture](../adrs/ADR-WEB-current-web-architecture.md#deferred-web-responsibilities) | Launch venue map metadata is keyed by the known slug; operational data is supplied by the API |
| 14 | **Booking Lifecycle** | Owner-Scoped Hold Release Endpoint (`POST /bookings/:bookingId/release`) | Explicitly Deferred / Remediation Debt | [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) §4.3 | Pending holds expire via 10-min TTL only (`expire-pending-holds`) |
| 15 | **Pricing** | Stackable Coupons (`coupons.is_stackable`) | Explicitly Deferred | [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain C note | Schema/service apply one coupon per booking after unit modifiers |
| 16 | **Web DX and Testing** | Web Modernization Tooling and Testing Expansion (Prettier, Husky, lint-staged, `checkJs`/`tsc --noEmit`, Vitest/RTL, Customer OTP/RBAC-Staff E2E, `useReportWebVitals`/`@next/bundle-analyzer`, `.github/workflows` CI) | Intentionally Deferred (`Phases 6–7`) / Partial | [Web architecture decisions](../adrs/ADR-WEB-current-web-architecture.md) | ESLint with the `@/app/*` boundary rule, `node:test`, and nine Playwright specs exist. The dedicated customer-auth spec covers login, resend, onboarding and checkout. My Bookings covers server pagination and status filtering. Pricing covers staff pricing denial, and the overview and operations specs cover reporting, cancellation and block release. `.github/` does not exist, `jsconfig.json` lacks `checkJs`, and `web/package.json` lacks `format` and `tsc` scripts. |
| 17 | **Production Ops** | Deployment, health, HTTPS, backup/restore, monitoring and CI/CD | Essential launch verification; advanced tooling deferred | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#production-readiness-and-future-tooling), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md) | Application health, logging and administrative audit events exist. Confirm compatible Next.js runtime and capacity, ingress and backup/restore. New monitoring integrations, structured log sinks and CI/CD remain future work. |
| 18 | **Venue Management** | Operator-editable venue settings | Deferred (Gap 3.3) | [Gap 3.3](#gap-33-admin-venue-settings-api-and-ui-patch-venuesid--rollover-advance-window-tax-rate-contact-info--deferred) | Existing controlled venue and environment configuration is sufficient for the current single-venue scope. |
| 19 | **Booking UI** | Collapsible per-unit summary, additional date picker, court toggle cards and separate booking-history grouping | Deferred (Gap 6.3 and presentation enhancement from Gap 6.4) | UI/UX specification §§2.2–2.4, 3.1 | Existing slot/date selection, pricing and summary remain available. Booking history status filtering and pagination are implemented. |
| 20 | **Reviews** | Database-backed landing page reviews | Deferred (Gap 7.1) | UI/UX specification §2.1 | Existing public review API and DAL are built. Verify the static testimonials before public launch. |
| 21 | **Reviews** | Admin review moderation UI | Deferred (Gap 7.2) | API specification §9 | Existing permission-gated moderation APIs are built. |
| 22 | **Notifications** | Additional immediate booking, cancellation and refund notices | Deferred (Gap 8.1) | Business logic §8; WhatsApp integration §4.1 | Outbox types and additional templates remain future work. Existing manual credits and scheduled notifications remain available. |
| 23 | **Media** | R2 integration and dynamic court image uploads | Deferred (Gap 9.1) | Product overview §2; database schema `courts` | Existing static images and reserved schema fields remain; review photos are already tracked in Item 10. |
| 24 | **Booking UI** | Customer choice to apply wallet credits at checkout | Deferred (Gap 6.1) | UI/UX specification §§2.2–2.4; Business logic §§5.2, 7.2 | The existing checkout automatically applies available credits. |
| 25 | **Booking UI** | Independent booking-time confirmation and waiver-policy acknowledgement controls | Deferred (Gap 6.2) | UI/UX specification §2.4; Business logic §§5.2, 6.3 | The existing combined acknowledgement submits both required values. |

---

## 5. Verification Performed in This Audit

* **Documentation Coverage:** Inspected all `.md` and `.txt` files across `README.md`, `llms.txt`, `docs/` (product specs, API/DB specs, ADRs 001–014, integrations, operations, AI context, web modernization plans, prompts, archive, audits), `server/README.md`, and `web/README.md`.
* **Source Code Cross-Verification:** Inspected `server/prisma/schema.prisma`, `server/prisma/seed.mjs`, `server/src/app.js`, `server.js`, `routes/index.js`, `config/env.js`, all feature modules (`auth`, `users`, `venues`, `bookings`, `payments`, `reviews`, `rewards`, `notifications`, `openapi`, `health`), `server/scripts/*`, `web/src/proxy.js`, `web/src/lib/{rbac,dal,actions,services,normalizers}.js`, all `(marketing)`, `(booking)`, `(auth)`, `(dashboard)`, `(admin)` pages/components, `web/e2e/*.spec.js`, `web/package.json`, `web/jsconfig.json`, `web/eslint.config.mjs`.
* **Commands Executed in the original audit:**
  * `web`: `npm run test` → **102 passed, 0 failed, 0 skipped**; `npm run lint` → **exited 0**.
  * `server`: `npm run test:unit` → **159 passed, 3 failed** (all 3 failures in [`bookings-repository.test.js`](../../server/tests/database/bookings-repository.test.js) [2] and [`users-repository.test.js`](../../server/tests/database/users-repository.test.js) [1] threw `PrismaClientKnownRequestError` on `prisma.user.create()` because no local PostgreSQL test database instance was running).
  * Not run: `server` integration suite (`npm run test:integration`), `web` Next.js production build, and Playwright E2E specs (`web/e2e/`) — the original audit lacked a suitable live test connection and build environment. The current test policy uses a proven same-database scratch schema.

* **Promotions follow-up verification:** Server `npm test` passed 262 tests on disposable PostgreSQL 18, including clean migration, populated upgrade, coupon contention, and Razorpay capture and refund reconciliation with provider fixtures. Web `npm test` passed 106 tests, and the Next.js production build succeeded. The complete Chromium suite with `ADMIN_DESKTOP_AUDIT=1` passed all seven workflows. OpenAPI tests passed and the Postman collections were regenerated.

* **Admin authentication and user management verification (2026-12-18):** The complete server `npm test` suite passed 265 tests on disposable PostgreSQL 16, including populated migration, account and invitation transitions, cross-venue authorization, credit idempotency and rollback, notification dispatch, and verified phone changes. Web `npm test` passed 109 tests; lint and production build passed. Chromium with `ADMIN_DESKTOP_AUDIT=1` passed all eight workflows, including the new management flow at mobile and desktop sizes, existing auth and recovery, and the desktop permission and notification audits. The new migration, migration status and manual cleanup script succeeded. Live email and WhatsApp use external provider configuration and remain separate operational smoke tests.

* **Customer authentication verification (2026-12-18):** The complete server `npm test` suite passed 271 tests on fresh disposable PostgreSQL 16, including concurrent OTP send/verify, superseded and expired codes, provider failure recovery, and linked admin identity isolation. Web `npm test` passed 112 tests, lint and production build passed, and all 10 Chromium workflows passed with `ADMIN_DESKTOP_AUDIT=1`. The customer-auth browser tests verified actual resend records, early cooldown rejection, failure recovery, duplicate-click protection, dedicated onboarding, checkout dismissal and resumed selection. All 14 existing migrations and the seed succeeded, and the Auth Postman collection was regenerated. Live WhatsApp delivery remains an operational check.

* **Dedicated authentication UI scope adjustment (2026-12-18):** All 112 frontend unit tests, 33 focused backend authentication tests, four focused PostgreSQL authentication integration tests, and all 10 Chromium workflows passed. Frontend lint, the affected server test-fixture lint and the production build passed. Browser assertions verify the absence of the withdrawn controls on login and onboarding, with masked phone display, resend, invalid-code recovery, successful OTP verification, onboarding submission and checkout preserved.

* **Venue, courts and scheduling verification (2026-12-19):** After the final implementation review, the full server suite passed 287 tests on a fresh disposable PostgreSQL 18 database, including venue isolation, exact exception filters, concurrent court edits, booking and payment contention at hold expiry, late capture recovery and legacy court reseeding. All 114 web unit tests, lint, production build, and all 11 Chromium workflows with `ADMIN_DESKTOP_AUDIT=1` passed. The court browser workflow verifies mobile and desktop editing, long surface names, stale revisions, booking conflict feedback, live customer availability, failed availability refresh recovery, invalid filter feedback, and court inventory and exception pagination. The existing 14 migrations and final seed entrypoint succeeded. OpenAPI coverage passed and the Admin Operations Postman collection and environment were regenerated with opt-in exception filters.

* **My Bookings pagination verification (2026-12-22):** All 272 backend database-independent tests, 50 PostgreSQL-backed tests, 120 frontend unit tests, and 13 integrated Chrome workflows with `ADMIN_DESKTOP_AUDIT=1` passed. Both lint suites, Prisma validation and generation, the production build, OpenAPI coverage and Users Postman regeneration passed. A 29-booking synthetic history verified traversal beyond the first 20, filtered totals, deterministic ordering, customer isolation, administrative-block exclusion, empty and out-of-range results, and invalid-query handling. The browser workflow verified pagination, filter and page-size resets, history and refresh, loading, retry after API failure, review and reward actions, and mobile layout. Direct desktop and mobile visual and keyboard inspection identified a clipped page-size label, which was corrected and verified with a rebuilt application and complete browser rerun. The existing baseline and seed succeeded in an authorized restricted PostgreSQL 18 scratch schema. The test schema, login and temporary configuration were removed after ownership, dependency and session checks.

* **Final Gap 6.4 review (2026-12-22):** Reconciled pagination metadata when matching rows change between database reads, validated booking history envelopes at the DAL boundary, limited badge enrichment to pending rewards, and preserved dashboard query parameters through sign-in and onboarding redirects. The customer redirect guard now rejects embedded tabs and newlines that would otherwise be removed by URL parsing. OpenAPI documents the actual three-field pagination object. Regression coverage exercises concurrent count changes, malformed booking and reward responses, authenticated deep links, onboarding and token renewal, and unsafe redirect rejection. All 273 backend database-independent tests, 50 PostgreSQL-backed tests, 120 frontend tests and 13 integrated Chrome workflows with the desktop audit enabled passed. Both lint suites, Prisma validation and generation, the production build and Postman regeneration passed. The restricted review scratch schema, login and temporary configuration were removed after dependency and session checks.

---

## 6. Mandatory Post-Implementation Finalization Phases

> **Mandatory Execution Sequencing:**  
> The finalization phases below apply after all approved current-scope implementation requirements in Section 3 are complete. Deferred requirements remain in the future-work register. Routine regression testing for each change can proceed independently.

### 6.1 Phase 1: Complete Legacy Cleanup & Database Verification
* **Prerequisite Gate:** All active, approved Section 3 implementation requirements are complete.
* **Codebase Cleanup:** Completely remove obsolete and unnecessary legacy code, replaced implementations, backward-compatibility layers, aliases, duplicate functionality, unused dependencies, outdated configurations, and development artifacts. Because the project is still under development and is not live, do not retain unnecessary legacy implementations or backward compatibility.
* **Database Verification:** Verify migration and seed behavior in an approved, restricted scratch schema within the existing development database, using synthetic records. Reset or destructive cleanup of an existing database requires separate authorization. The approved in-place development reset and post-reset verification are complete.

### 6.2 Phase 2: Comprehensive End-to-End Testing
* **Prerequisite Gate:** Phase 1 (Section 6.1) legacy cleanup and database verification are complete.
* **Full Verification Scope:** Exercise every implemented feature, applicable user role, complete user workflow, scenario, condition, and relevant edge case across backend, frontend, API, database, permissions, validations, success and failure scenarios, responsive layouts, and supported browsers using unit tests, integration tests, Playwright automation, and live browser interactions.
* **Issue Resolution & Exit Criteria:** Resolve all discovered issues and repeat testing until all critical workflows pass, documenting any remaining limitations explicitly.


**Development cleanup verification (2026-12-21):** The consolidated baseline passed the historical catalog comparison in the existing development database using a restricted scratch schema, then Prisma deploy and repeat-deploy validation. Current regression results were 253 backend database-independent tests, 42 PostgreSQL tests, 116 frontend tests and all 11 Chromium workflows with desktop auditing enabled. Both lint suites and the normal production web build succeeded. All temporary database objects and credentials were removed. After explicit approval, the existing development database was reset in place, the baseline applied and the seed initialized. The deployed catalog matched the rehearsal, the repeat seed changed no rows, and local API readiness and booking smoke checks passed. No additional database was created.
