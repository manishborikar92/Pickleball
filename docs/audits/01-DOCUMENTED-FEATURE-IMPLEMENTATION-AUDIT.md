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
| **Fully Implemented (Excluded from Gap List)** | **34** | Verified complete in code; excludes previously completed historical items removed during consolidation |
| **Remaining Implementation Gaps (Active Scope)** | **23** | **8 Missing**, **14 Partially Implemented**, **1 Unclear** (conflicting specification rule) |
| **Explicitly Deferred / Planned / External Ops** | **17** | Documented as intentionally deferred, planned follow-up, or external Meta/Resend/Razorpay/infra setup |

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
8. **Online Booking PIN Generation and Owner Display** — Implemented in [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js#L79-L82) and [`BookingDetailView.js`](../../web/src/components/features/booking/BookingDetailView.js#L103-L108); physical smart-lock and door access integration remains explicitly **Deferred** (see Section 4).
9. **Scheduled WhatsApp Reminders (`T-24h`/`T-2h`) and Post-Session Review Request Infrastructure** — Scheduler, outbox, transport abstraction, and `/admin/settings` controls are implemented in [`notifications.planner.js`](../../server/src/modules/notifications/notifications.planner.js), [`notifications.service.js`](../../server/src/modules/notifications/notifications.service.js), and [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js); only external Meta configuration remains (see Section 4).
10. **Permanently Deleting Operating-Hours Templates** — Documented in [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L646) (§10.1) and [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1038-L1046) (§10) as supporting deactivation (`is_active: false`) rather than permanent template deletion (confirmed in [`admin-calendar.routes.js`](../../server/src/modules/venues/admin-calendar.routes.js#L34-L45), where only daily exceptions expose `DELETE`). Excluded as non-gap.

### 2.2 Corrections Made to Prior Audit Assessments
* **Admin Booking Slots and Schedule Management status:** Previously marked completely built; refined because [`ScheduleManager.js`](../../web/src/components/features/admin/ScheduleManager.js#L70-L75) omits the `court_id` exception filter UI supported by `GET /admin/venues/:venueId/exceptions`, and force-cancellation / block release remain missing (see Gaps 3.1, 4.2, and 4.3).
* **Admin Dynamic Pricing Rules status:** Previously marked entirely missing; refined to **Partially implemented** because dynamic rule evaluation (`time_modifier`, `court_modifier`, `flash_sale`) is implemented in [`booking-pricing.service.js`](../../server/src/modules/bookings/booking-pricing.service.js#L18-L82), while admin CRUD REST APIs and `/admin/pricing` UI (`PricingManager.js`) are missing (Gap 5.2).
* **Admin Overview implementation details:** Previously cited a deleted mock helper in `lib/api.js`; updated to reflect [`web/src/lib/dal/admin.js`](../../web/src/lib/dal/admin.js#L34-L63), which now reads real `activeCourts` via `getVenue()` and returns `null` (rendered as `"—"` in [`AdminOverview.js`](../../web/src/components/features/admin/AdminOverview.js#L8-L14)) for missing backend analytics metrics (Gap 4.1).
* **Admin force-cancellation endpoint path:** Updated stale `POST /bookings/:id/cancel` reference to the documented `POST /admin/bookings/:id/cancel` contract in [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1072) (Gap 4.2).
* **Playwright E2E scope:** Updated prior summary citing only admin lifecycle E2E tests; [`web/e2e/`](../../web/e2e) now includes four specs (`admin-desktop-audit`, `admin-lifecycle`, `admin-operations`, `razorpay-checkout`) alongside `node:test` suites (Section 4, Item 16).

---

## 3. Active Implementation Gaps

### 3.1 Admin Authentication and User Management

#### Gap 1.1: Admin Account Directory, Role/Status Controls, and Invitation Revocation/Withdrawal
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L215-L221) (§2.5 *Account Deactivation / Suspension*), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L677) (§7 *Admin Account Management*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1111-L1123) (§10 *Admin Account Management*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L131-L168) (Domain B `admin_credentials`, `admin_lifecycle_tokens`), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md#L55).
* **Documented requirement:** Operators with `manage_courts` / Super Admin rights must be able to list invited/active admin accounts with status (`GET /admin/accounts`), update admin name/email/venue role (`PATCH /admin/accounts/:id`), suspend (revoking active sessions), re-activate, unlock locked accounts early, force password reset (`POST /admin/accounts/:id/{suspend,activate,unlock,force-password-reset}`), and revoke or withdraw pending invitations.
* **Current implementation status:** **Missing** *(invitation creation and cooldown resend exist under `POST /auth/admin/invitations`; non-invite account management and invitation revocation/withdrawal have zero implementation)*.
* **Existing implementation:** [`auth.routes.js`](../../server/src/modules/auth/auth.routes.js#L47-L57) mounts `login`, `invitations` POST, `activate`, `forgot-password`, `reset-password`, and `change-password`. [`users/page.js`](../../web/src/app/(admin)/admin/users/page.js#L5-L9) and [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js#L4-L16) only render `AdminInvitationForm`.
* **Remaining gap:** Missing `GET /admin/accounts`, `PATCH /admin/accounts/:id`, `POST /admin/accounts/:id/{suspend,activate,force-password-reset,unlock}`, standalone invitation revocation and pending-invitation withdrawal endpoints/transactions (including active-session revocation on suspend), audit events, and admin UI tables/controls on `/admin/users`.
* **Dependencies / relevant areas:** `server/src/modules/auth/`, [`routes/index.js`](../../server/src/routes/index.js), [`schema.prisma`](../../server/prisma/schema.prisma), `web/src/app/(admin)/admin/users/`, [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js).
* **Priority / severity:** **High** — Operators cannot list pending invitations, revoke mistakenly issued invites, unlock/suspend admins, or update roles without direct database access.

#### Gap 1.2: Admin Customer Lookup, History Viewing, Manual Credits, and Phone Update
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L662) (§10.3), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L586) (§7.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L676) (§7 *Users*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1100-L1110) (§10 *User Management*).
* **Documented requirement:** Authorized admins must be able to search customers by phone (`GET /admin/users` — `manage_bookings`), inspect booking history (`GET /admin/users/:id/bookings`), wallet ledger (`GET /admin/users/:id/wallet` — `issue_credits`), and reward instances (`GET /admin/users/:id/rewards` — `manage_bookings`), manually issue wallet credits (`POST /admin/users/:id/credits` — `issue_credits`), and update a customer's phone number with uniqueness validation (`PATCH /admin/users/:id/phone` — `manage_courts`).
* **Current implementation status:** **Missing** *(only caller-scoped `/users/me*` endpoints exist; `/admin/users` UI contains no customer lookup or support actions)*.
* **Existing implementation:** [`users.routes.js`](../../server/src/modules/users/users.routes.js#L23-L26) only serves `/me`, `/me/bookings`, `/me/wallet`. [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js#L4-L16) renders only the admin invitation form.
* **Remaining gap:** All six `/admin/users*` backend endpoints with venue-scoped authorization, validation, transactional ledger/audit writes, and the customer search + detail UI on `/admin/users`.
* **Dependencies / relevant areas:** `server/src/modules/users/`, `server/src/modules/rewards/`, [`routes/index.js`](../../server/src/routes/index.js), [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js).
* **Priority / severity:** **High** — Explicitly listed as a Launch screen (`02-BUSINESS-LOGIC.md` §10.3 & `03-UI-UX-SPECIFICATION.md` §7); required for customer phone changes (omitted from self-service `/dashboard/profile`) and manual credit adjustments (`02-BUSINESS-LOGIC.md` §7.3).

#### Gap 1.3: Admin Login Password Show/Hide Toggle and Lockout Expiry Timestamp
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L586-L598) (§6.1 *Admin Login Page — Layout & Behaviour*).
* **Documented requirement:** Password input on `/admin/login` must include a show/hide toggle; `ACCOUNT_LOCKED` must display `"Account locked due to too many failed attempts. Try again at [time]."` using the backend's `locked_until` value.
* **Current implementation status:** **Partially implemented**.
* **Existing implementation:** [`AdminLoginForm.js`](../../web/src/components/features/auth/AdminLoginForm.js#L55-L65) renders a standard `type="password"` `<Input>` without visibility toggle. [`signInAdminAction`](../../web/src/lib/actions/auth.js#L185) handles `ACCOUNT_LOCKED` with a static `"Too many unsuccessful attempts. Wait 30 minutes or reset your password."` message without formatting `locked_until`.
* **Remaining gap:** Client password reveal toggle button on `AdminLoginForm` and surfacing the backend `locked_until` timestamp in the lockout error message.
* **Dependencies / relevant areas:** [`AdminLoginForm.js`](../../web/src/components/features/auth/AdminLoginForm.js), [`web/src/lib/actions/auth.js`](../../web/src/lib/actions/auth.js).
* **Priority / severity:** **Low** — Core login and lockout security operate cleanly; UX polish gap against spec §6.1.

---

### 3.2 Customer Authentication UI and Spec Alignment

#### Gap 2.1: OTP Resend Action Wiring, 30-Second Countdown, and Masked Phone Display
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L155-L162) (§2.3 Step 2 *OTP Entry*), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L247-L249) (§2.7 *Dedicated Login Page*).
* **Documented requirement:** The OTP screen must display the masked phone number (`"Sent to +91 XXXXX XXXXX"`, last 5 digits visible) and a `"Resend Code"` control governed by a 30-second countdown timer that actually triggers a new OTP send (`POST /auth/otp/send`).
* **Current implementation status:** **Partially implemented**.
* **Existing implementation:** [`OtpForm.js`](../../web/src/components/features/auth/steps/OtpForm.js#L39-L77) accepts an optional `onResend` callback, displays unmasked `Sent to {phone}.`, has no 30-second countdown state, and sets local error copy `"Verification code has been resent."` when clicked. Neither [`CustomerLoginForm.js`](../../web/src/components/features/auth/CustomerLoginForm.js#L79-L85) nor [`CustomerCheckoutAuthGate.js`](../../web/src/components/features/auth/CustomerCheckoutAuthGate.js#L109-L116) passes `onResend` to `<OtpForm>`. (Backend cooldown enforcement in [`auth.service.js`](../../server/src/modules/auth/auth.service.js#L130-L136) works on `/otp/send`).
* **Remaining gap:** Wire `onResend` in both `CustomerLoginForm` and `CustomerCheckoutAuthGate` to call `sendCustomerOtpAction(phone)`, implement the 30-second cooldown countdown before enabling resend, and mask the first 5 digits of the phone display.
* **Dependencies / relevant areas:** [`OtpForm.js`](../../web/src/components/features/auth/steps/OtpForm.js), [`CustomerLoginForm.js`](../../web/src/components/features/auth/CustomerLoginForm.js), [`CustomerCheckoutAuthGate.js`](../../web/src/components/features/auth/CustomerCheckoutAuthGate.js).
* **Priority / severity:** **Medium** — Directly affects end users needing an OTP resend during login or checkout.

#### Gap 2.2: Dedicated Login and Onboarding Step Progress Indicators and OTP Back Arrow
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L237-L240) (§2.7 `/login`), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L278-L280) (§2.8 `/onboarding`).
* **Documented requirement:** `/login` requires a step progress indicator (`Step 1 of 2` / `Step 2 of 2`) and a back-arrow on the OTP step to return to phone entry; `/onboarding` requires `"Step 2 of 2 — Almost done!"`.
* **Current implementation status:** **Partially implemented**.
* **Existing implementation:** [`CustomerLoginForm.js`](../../web/src/components/features/auth/CustomerLoginForm.js#L69-L88) switches cleanly between `PhoneForm` and `OtpForm`, and [`NameForm.js`](../../web/src/components/features/auth/steps/NameForm.js#L46-L47) renders `"Almost there!"`, but neither renders a step progress indicator or a back button to edit the phone number on the OTP step.
* **Remaining gap:** Step counter labels and an OTP-to-phone back action button in `CustomerLoginForm` / `OtpForm` / `NameForm`.
* **Dependencies / relevant areas:** [`CustomerLoginForm.js`](../../web/src/components/features/auth/CustomerLoginForm.js), [`OtpForm.js`](../../web/src/components/features/auth/steps/OtpForm.js), [`NameForm.js`](../../web/src/components/features/auth/steps/NameForm.js).
* **Priority / severity:** **Low** — Usability polish on `/login` and `/onboarding`.

#### Gap 2.3: `POST /auth/otp/verify` `admin_dashboard` Precedence Rule Conflict
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L101-L104) (§2.2 step 4) and [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L114-L116) (§2) vs. [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L300-L302) (§2.8) and [`ADR-013`](../adrs/ADR-013-admin-account-lifecycle.md#L9-L15).
* **Documented requirement:** Conflicting statements in the project documentation: `02-BUSINESS-LOGIC.md` §2.2 step 4 and `02-API-SPECIFICATION.md` §2 state that on `POST /auth/otp/verify`, if a non-customer role exists, `next_step = "admin_dashboard"` (taking priority over `complete_onboarding`). Conversely, `02-BUSINESS-LOGIC.md` §2.8 (`Customer who later becomes an admin user`) and `ADR-013` state that OTP sessions remain strictly customer-scoped and admin console access requires email/password login (`auth_method = 'admin_password'`).
* **Current implementation status:** **Unclear** *(conflicting documentation statements; code implements strict separation per ADR-013)*.
* **Existing implementation:** [`auth.service.js`](../../server/src/modules/auth/auth.service.js#L203-L207) serializes every OTP login as `customer` (`permissions: ['view_own_bookings']`) and returns only `'resume_booking'` or `'complete_onboarding'`, never `'admin_dashboard'`. [`CustomerLoginForm.js`](../../web/src/components/features/auth/CustomerLoginForm.js#L52-L57) only branches on `complete_onboarding` vs default redirect.
* **Remaining gap:** Either reconcile [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L101-L104) §2.2 and [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L114-L116) to remove the obsolete `admin_dashboard` OTP branch, or confirm whether any legacy behavior was intended.
* **Dependencies / relevant areas:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md), [`auth.service.js`](../../server/src/modules/auth/auth.service.js).
* **Priority / severity:** **Low** — Code enforces the safer security design (`ADR-013`), leaving only stale documentation inconsistency.

---

### 3.3 Venue, Courts, and Scheduling

#### Gap 3.1: Admin Daily Exceptions Court Filter (`court_id`) in Schedule UI
* **Source documentation references:** [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1048) (§10 *Schedule Management*).
* **Documented requirement:** Daily schedule exceptions list filters (`from`, `to`, `court_id`, `page`, `limit`) must allow operators on `/admin/schedule` to filter daily exceptions by court as well as date range.
* **Current implementation status:** **Partially implemented** *(API supports `court_id`; frontend UI does not expose it)*.
* **Existing implementation:** [`admin-calendar.routes.js`](../../server/src/modules/venues/admin-calendar.routes.js#L39-L42) and [`admin-calendar.service.js`](../../server/src/modules/venues/admin-calendar.service.js#L86-L89) accept `court_id`. [`ScheduleManager.js`](../../web/src/components/features/admin/ScheduleManager.js#L70-L75) renders only `From` and `Through` date inputs.
* **Remaining gap:** Add the `Court` selector and query-param wiring to the exceptions filter form in `ScheduleManager.js` (and `admin/schedule/page.js` query forwarding if needed).
* **Dependencies / relevant areas:** [`ScheduleManager.js`](../../web/src/components/features/admin/ScheduleManager.js), [`admin/schedule/page.js`](../../web/src/app/(admin)/admin/schedule/page.js), [`admin-operations.js`](../../web/src/lib/schemas/admin-operations.js).
* **Priority / severity:** **Low** — API works; UI usability enhancement for multi-court venues.

#### Gap 3.2: Admin Court Details, Surface, Cover Image, and Status Management API and UI
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L675) (§7 *Courts*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L30-L44) (Domain A `courts`).
* **Documented requirement:** Authorized admins (`manage_courts` — `super_admin`) must be able to edit court details (name, surface type, cover images) and operational status (`active`, `maintenance`, `offline`) via REST API and `/admin/courts`.
* **Current implementation status:** **Missing** *(read-only court display exists)*.
* **Existing implementation:** [`venues.routes.js`](../../server/src/modules/venues/venues.routes.js#L20-L22) exposes only `GET` routes. [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js#L4-L21) renders a read-only table of courts. `courts` table in [`schema.prisma`](../../server/prisma/schema.prisma) contains `name`, `surfaceType`, `coverImageUrl`, and `status` (`active|maintenance|offline`).
* **Remaining gap:** Backend court mutation endpoint(s) gated by `manage_courts` (handling conflict checks with existing bookings when marking offline/maintenance), Server Actions/DAL handlers, and interactive edit UI on `/admin/courts`.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js), `web/src/app/(admin)/admin/courts/`.
* **Priority / severity:** **High** — Documented Launch admin screen; admins currently cannot toggle a court to `maintenance`/`offline` or update court metadata via the UI.

#### Gap 3.3: Admin Venue Settings API and UI (`PATCH /venues/:id` — Rollover, Advance Window, Tax Rate, Contact Info)
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L335-L380) (§3.3, §4.2), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L678) (§7 *Settings*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L9-L26) (Domain A `venues`).
* **Documented requirement:** Authorized admins (`manage_venues` — `super_admin`) can update venue-level operational settings including `rollover_time`, `advance_booking_days`, `tax_rate`, and facility contact information via REST API (`PATCH /venues/:id`) and `/admin/settings`.
* **Current implementation status:** **Partially implemented** *(`/admin/settings` exists for WhatsApp notification toggles only; venue configuration fields cannot be edited via API or UI)*.
* **Existing implementation:** [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js) and [`notifications.routes.js`](../../server/src/modules/notifications/notifications.routes.js#L33-L53) implement `GET/PATCH /notifications/settings` and notification logs. `venues` schema holds `rolloverTime`, `advanceBookingDays`, `phone`, `secondaryPhone`, `email`, while tax rate is read strictly from `BOOKING_TAX_RATE` in [`env.js`](../../server/src/config/env.js#L237). [`venues.routes.js`](../../server/src/modules/venues/venues.routes.js) has no `PATCH` route.
* **Remaining gap:** Backend `PATCH /venues/:id` endpoint (and tax rate persistence if configurable per venue beyond `BOOKING_TAX_RATE` env), cache tag invalidation (`venue:<slug>`), and venue configuration form section on `/admin/settings`.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`schema.prisma`](../../server/prisma/schema.prisma), [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js).
* **Priority / severity:** **Medium** — Currently requires DB edits or server env restarts to change rollover time, advance window, or contact info.

---

### 3.4 Admin Bookings and Overview Analytics

#### Gap 4.1: Admin Overview Dashboard Live Revenue, Utilization, Pending Holds, and Today's Activity API
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L656-L669) (§10.3–10.3.1), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L671) (§7 *Overview / Home*), [`03-issues-register.md`](../plans/web-modernization/03-issues-register.md#L86-L88) (`ME-3`).
* **Documented requirement:** Overview dashboard displays a live court slot grid / activity view for today, pending bookings count, today's revenue derived from `payments` (`gateway = 'razorpay'`, `status = 'success'`, minus processed refunds — plus cash if applicable), and utilization metrics.
* **Current implementation status:** **Partially implemented** *(frontend shell reads real active courts count and renders `"—"` placeholders safely; backend analytics endpoint does not exist)*.
* **Existing implementation:** [`web/src/lib/dal/admin.js`](../../web/src/lib/dal/admin.js#L34-L63) calls `getVenue(VENUE.slug)` to populate real `activeCourts`, explicitly leaving `revenueToday: null`, `utilization: null`, `pendingBookings: null`, and `bookings: []`. [`AdminOverview.js`](../../web/src/components/features/admin/AdminOverview.js#L8-L35) renders `"—"` for null KPIs and an empty `AdminTable`.
* **Remaining gap:** Backend analytics/overview endpoint (`GET /admin/overview` or `GET /admin/venues/:venueId/overview`) computing `payments`-table net revenue per `02-BUSINESS-LOGIC.md` §10.3.1, utilization, pending hold count, and today's court grid/bookings, wired into `getAdminOverview()`.
* **Dependencies / relevant areas:** `server/src/modules/bookings/`, `server/src/modules/payments/`, [`web/src/lib/dal/admin.js`](../../web/src/lib/dal/admin.js), [`AdminOverview.js`](../../web/src/components/features/admin/AdminOverview.js).
* **Priority / severity:** **High** — Documented Launch reporting screen; operators currently have no revenue or utilization overview.

#### Gap 4.2: Admin Force-Cancellation and Wallet Credit Issuance (`POST /admin/bookings/:id/cancel` and UI)
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L570-L586) (§7.2–7.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L672) (§7 *Bookings*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1072-L1098) (§10 *Booking Management*), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md#L76), [`02-PAYMENT-INTEGRATION.md`](../integrations/02-PAYMENT-INTEGRATION.md#L31).
* **Documented requirement:** Admins with `manage_bookings` (and/or `issue_credits` per RBAC table) can force-cancel an upcoming confirmed/walk-in booking strictly before its local session start time, transitioning `bookings.status` and child `booking_slots.status` to `cancelled`, atomically crediting `users.wallet_credits` and inserting a `wallet_transactions` row (`credit_issued`), rejecting `completed` bookings cleanly, and notifying the user via WhatsApp.
* **Current implementation status:** **Missing** *(wallet schema and expiry-rollback helpers exist; admin cancellation route, business validation, and UI action do not exist)*.
* **Existing implementation:** [`admin-bookings.routes.js`](../../server/src/modules/bookings/admin-bookings.routes.js#L32-L52) mounts list, availability, walk-in preview/create, and block create only. [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js) displays bookings with no row actions.
* **Remaining gap:** Venue-scoped `POST /admin/bookings/:id/cancel` (or `/admin/venues/:venueId/bookings/:id/cancel`) enforcing pre-start check and completed terminal lock, transactional status + wallet ledger update (and voiding scheduled notifications, plus triggering force-majeure notification — see Gap 8.1), and cancel modal/button on `/admin/bookings`.
* **Dependencies / relevant areas:** `server/src/modules/bookings/`, `server/src/modules/users/`, `server/src/modules/notifications/`, [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js).
* **Priority / severity:** **High** — Essential operational workflow for weather/maintenance closures at an outdoor facility.

#### Gap 4.3: Admin Release of Saved Court Blocks (`admin_block`)
* **Source documentation references:** Prior admin booking/schedule operational gap review; underlying admin block contract in [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L548-L551) (§6.4), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1071) (§10 `POST /admin/venues/:venueId/bookings/block`), and [`ADR-014`](../adrs/ADR-014-admin-calendar-consistency.md#L16).
* **Documented requirement:** Authorized admins must be able to release an existing saved court block (`admin_block`) at their venue, updating both the booking and its `booking_slots` together so slots return to public availability.
* **Current implementation status:** **Missing**.
* **Existing implementation:** [`admin-bookings.routes.js`](../../server/src/modules/bookings/admin-bookings.routes.js#L51) and [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js) support creating and listing `admin_block` rows, with no release/delete action.
* **Remaining gap:** Transactional release endpoint for an existing `admin_block` booking + child slots, and a release action button with availability refresh in `BookingsManager.js`.
* **Dependencies / relevant areas:** [`admin-bookings.routes.js`](../../server/src/modules/bookings/admin-bookings.routes.js), [`bookings.service.js`](../../server/src/modules/bookings/bookings.service.js), [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js), [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js).
* **Priority / severity:** **Medium** — Currently a created court block cannot be undone from the admin UI or bookings API.

---

### 3.5 Promotions, Coupons, and Dynamic Pricing

#### Gap 5.1: Admin Coupon Management REST API and `/admin/pricing` UI
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L652-L654) (§10.2), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L674) (§7 *Pricing Manager*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1054-L1061) (§10 *Pricing Management*), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md#L107), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#L33).
* **Documented requirement:** Admins with `edit_pricing` can list, create, update, and activate/deactivate promo coupons (`GET/POST /admin/venues/:id/coupons`, `PATCH /admin/coupons/:id`) via HTTP API and `/admin/pricing`.
* **Current implementation status:** **Partially implemented** *(CLI script exists; zero HTTP CRUD routes or admin UI)*.
* **Existing implementation:** [`create-promo-code.mjs`](../../server/scripts/create-promo-code.mjs) (`npm run promo:create`) provisions coupons via Prisma directly; checkout quote logic applies `coupons`. No coupon HTTP endpoints exist in `server/src/modules/venues/` or [`routes/index.js`](../../server/src/routes/index.js), and [`PricingManager.js`](../../web/src/components/features/admin/PricingManager.js) has no coupon UI.
* **Remaining gap:** HTTP coupon CRUD endpoints gated by `edit_pricing` (and refactoring the CLI script to share domain validation), plus coupon list/create/toggle UI in `/admin/pricing`.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`create-promo-code.mjs`](../../server/scripts/create-promo-code.mjs), [`PricingManager.js`](../../web/src/components/features/admin/PricingManager.js), `web/src/app/(admin)/admin/pricing/`.
* **Priority / severity:** **Medium** — Workaround exists via backend CLI (`npm run promo:create`), but operators lack UI/API self-service.

#### Gap 5.2: Admin Dynamic Pricing Rules REST API and `/admin/pricing` UI
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L652-L654) (§10.2), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L674) (§7 *Pricing Manager*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1054-L1058) (§10 *Pricing Management*), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#L34).
* **Documented requirement:** Admins with `edit_pricing` can add, edit, deactivate, and reorder `pricing_rules` (`time_modifier`, `court_modifier`, `flash_sale`) via `GET/POST /admin/venues/:id/pricing-rules` and `PATCH /admin/pricing-rules/:id` and the `/admin/pricing` screen.
* **Current implementation status:** **Partially implemented** *(unit pricing waterfall engine works; HTTP CRUD APIs and UI are missing)*.
* **Existing implementation:** [`booking-pricing.service.js`](../../server/src/modules/bookings/booking-pricing.service.js#L10-L82) and [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js#L135-L144) read active `pricing_rules` from PostgreSQL and apply them. Zero pricing-rule HTTP endpoints exist, and [`PricingManager.js`](../../web/src/components/features/admin/PricingManager.js#L13) displays `"No pricing rules are available from the current backend APIs."`.
* **Remaining gap:** Pricing-rule REST CRUD endpoints (`edit_pricing`), JSONB rule payload validators, and interactive rule creation/edit/priority UI on `/admin/pricing`.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`booking-pricing.service.js`](../../server/src/modules/bookings/booking-pricing.service.js), [`PricingManager.js`](../../web/src/components/features/admin/PricingManager.js).
* **Priority / severity:** **Medium** — Requires direct database inserts to adjust pricing modifiers today.

#### Gap 5.3: Coupon Usage Tracking (`coupon_usages`), Usage Cap Enforcement, and Invalid Coupon Error Handling
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L378) (§4.2 #5), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L336-L366) (Domain C `coupons` and `coupon_usages`), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L1463-L1464) (§13 `COUPON_INVALID` and `COUPON_LIMIT_REACHED`), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md#L108).
* **Documented requirement:** The backend must reject unknown/inactive/wrong-venue coupons with `400 COUPON_INVALID`, enforce `max_uses_total` and `max_uses_per_phone` caps returning `400 COUPON_LIMIT_REACHED`, and insert a `coupon_usages` record (`coupon_id, booking_id, user_id, phone, used_at`) upon booking confirmation.
* **Current implementation status:** **Partially implemented** *(schema model and basic active/date-window discount math exist; validation errors, usage caps, and `coupon_usages` persistence are absent)*.
* **Existing implementation:** `couponUsages` is modeled in [`schema.prisma`](../../server/prisma/schema.prisma). However, [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js#L145-L169) returns `null` when a supplied `couponCode` is invalid/expired/wrong-venue rather than failing, never checks `couponUsages` counts against `maxUsesTotal` or `maxUsesPerPhone`, and [`confirmHeld`](../../server/src/modules/bookings/bookings.repository.js#L78-L92) / `createAdminReservation` never insert `coupon_usages` rows. On the frontend, [`useBookingSelection.js`](../../web/src/hooks/useBookingSelection.js#L326-L328) sets `couponMessage = "${appliedCouponCode} applied."` even when `discountAmount === 0`.
* **Remaining gap:** Return `COUPON_INVALID` / `COUPON_LIMIT_REACHED` errors when an entered code cannot be used, check usage limits under concurrency/confirmation, insert `coupon_usages` inside booking confirmation, and show accurate error feedback on invalid coupons in `OrderSummary` / `useBookingSelection`.
* **Dependencies / relevant areas:** [`bookings.repository.js`](../../server/src/modules/bookings/bookings.repository.js), [`bookings.service.js`](../../server/src/modules/bookings/bookings.service.js), [`useBookingSelection.js`](../../web/src/hooks/useBookingSelection.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js).
* **Priority / severity:** **High** — Currently any single-use or capped promo code can be redeemed unlimited times by any user, and invalid promo codes appear as `"applied"` with ₹0 discount.

---

### 3.6 Customer Booking, Checkout, and Dashboard UI

#### Gap 6.1: Checkout Wallet Credit Toggle
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L467) (§5.2 Step 4), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L106) (§2.2 Section 5) and [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L202) (§2.4).
* **Documented requirement:** When an authenticated customer has `wallet_balance > 0`, the booking summary and checkout confirmation step must include a **wallet credit toggle** allowing them to choose whether to apply wallet credits (`use_wallet_credits: true|false`).
* **Current implementation status:** **Partially implemented** *(backend supports optional `use_wallet_credits`; frontend auto-applies credits unconditionally without a toggle)*.
* **Existing implementation:** Backend [`bookings.validators.js`](../../server/src/modules/bookings/bookings.validators.js#L27-L29) accepts `use_wallet_credits` (default `false`). Frontend [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L331-L334) hardcodes `useWalletCredits: true`, and [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js#L37) / [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js#L160) subtract `walletBalance` without a switch control.
* **Remaining gap:** Add wallet credit toggle state and UI control in `OrderSummary` and `AuthFlow` when `walletBalance > 0`, passing that boolean into `checkoutBookingAction` / `confirmHeldBookingAction`.
* **Dependencies / relevant areas:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), [`bookingEngine.js`](../../web/src/lib/bookingEngine.js).
* **Priority / severity:** **Medium** — Users cannot opt out of spending wallet credits on a given booking.

#### Gap 6.2: Two-Checkbox Mandatory Waiver UI with Explicit Time Confirmation
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L469-L471) (§5.2 Step 4), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L546) (§6.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L203-L205) (§2.4).
* **Documented requirement:** Checkout must present **two separate mandatory checkboxes**: (1) explicit booking-time confirmation (`"I confirm my booking is for [full time string] and understand it is non-refundable."`) and (2) Terms & Liability Waiver acceptance (`"I accept the Terms & Conditions and Liability Waiver."`).
* **Current implementation status:** **Partially implemented** *(backend validates both `time_acknowledged` and `policy_accepted`; frontend renders a single combined checkbox)*.
* **Existing implementation:** [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js#L265-L285) renders one `<WaiverCheckbox>` that sets both `{ time: v, policy: v }`, without including the full session date/time string in the confirmation checkbox copy.
* **Remaining gap:** Split `AuthFlow.js` waiver into two independent checkboxes, rendering the full human-readable booking time string inside checkbox 1.
* **Dependencies / relevant areas:** [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js).
* **Priority / severity:** **Low–Medium** — AM/PM confirmation safety & legal UX compliance with §6.3 / §2.4.

#### Gap 6.3: Booking Summary Collapsible Per-Unit Breakdown, Calendar Picker Icon, and Court Toggle Cards
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L80-L106) (§2.2 Sections 2–5), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L202) (§2.4).
* **Documented requirement:** Booking page specifies (a) a calendar icon opening a full-date picker on the date strip (§2.2 #2), (b) court selection cards with checkboxes/toggles above the slot grid (§2.2 #3), and (c) a collapsible per-unit price breakdown in Summary & Checkout (§2.2 #5, §2.4).
* **Current implementation status:** **Partially implemented**.
* **Existing implementation:** [`DatePicker.js`](../../web/src/components/features/booking/DatePicker.js#L27-L31) defines a `CalendarButton` gated on `onCalendarOpen`, which [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L469-L473) never passes. [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js#L15) notes `"All courts are always visible — no court toggle or filter needed."` [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js#L113-L145) and [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js#L198-L221) display per-court subtotals, whereas `units` returned by `normalizePricePreviewResponse` in [`normalizers.js`](../../web/src/lib/normalizers.js#L95-L100) are not rendered in a collapsible per-slot list.
* **Remaining gap:** Add collapsible per-slot unit price breakdown in summary/checkout; decide/implement calendar popup trigger and court toggle cards if still desired by product spec.
* **Dependencies / relevant areas:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`DatePicker.js`](../../web/src/components/features/booking/DatePicker.js), [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js).
* **Priority / severity:** **Low** — Intentional or minor UI simplifications relative to early §2.2 wireframes.

#### Gap 6.4: My Bookings Upcoming / Past / Cancelled Grouping and Full Pagination
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L488-L495) (§3.1 *My Bookings*), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L445-L473) (§4 `GET /users/me/bookings`).
* **Documented requirement:** My Bookings lists bookings for the customer **grouped by Upcoming, Past, and Cancelled**, backed by `status`, `page`, and `limit` pagination query params on `GET /users/me/bookings`.
* **Current implementation status:** **Partially implemented**.
* **Existing implementation:** Backend `GET /users/me/bookings` implements `status`, `page`, and `limit` pagination. Frontend [`getUserBookings`](../../web/src/lib/dal/bookings.js#L34-L47) requests `/api/v1/users/me/bookings` without `status`/`page`/`limit` params, and [`BookingsView`](../../web/src/components/features/dashboard/DashboardViews.js#L178-L202) renders a single flat `DataTable` with a status dropdown (`confirmed`, `walk_in`, `completed`, `cancelled`), noting `"ready for future pagination from the API"`.
* **Remaining gap:** Tabbed or grouped Upcoming / Past / Cancelled sections and server-backed pagination beyond the default first page (`limit=20`).
* **Dependencies / relevant areas:** [`web/src/lib/dal/bookings.js`](../../web/src/lib/dal/bookings.js), [`DashboardViews.js`](../../web/src/components/features/dashboard/DashboardViews.js), [`dashboard/bookings/page.js`](../../web/src/app/(dashboard)/dashboard/bookings/page.js).
* **Priority / severity:** **Low–Medium** — Customers with >20 bookings will only see the first page until server pagination is wired.

---

### 3.7 Reviews and Landing Page

#### Gap 7.1: Landing Page Player Reviews Sourced from Database (`reviews` Table)
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L58) (§2.1 #5 *Player Reviews*).
* **Documented requirement:** The landing page's Player Reviews section must display star ratings and quoted review cards **sourced from the `reviews` table (`is_published = true`)**.
* **Current implementation status:** **Missing** *(hardcoded static mock data; backend endpoint and frontend DAL reader exist unused)*.
* **Existing implementation:** [`reviews.routes.js`](../../server/src/modules/reviews/reviews.routes.js#L75-L79) exposes `GET /api/v1/reviews?venue_id=` returning published reviews and aggregate rating summary. [`web/src/lib/dal/reviews.js`](../../web/src/lib/dal/reviews.js#L32-L42) implements cached `getVenueReviews(venueId)`, which is unused anywhere in `web/src/`. [`ReviewsSection.js`](../../web/src/components/features/landing/ReviewsSection.js#L3-L52) hardcodes 6 static placeholder testimonials.
* **Remaining gap:** Fetch published venue reviews via `getVenueReviews(VENUE.id)` (or `getVenue`) on the landing page with graceful empty/fallback handling and pass them to `ReviewsSection`.
* **Dependencies / relevant areas:** [`ReviewsSection.js`](../../web/src/components/features/landing/ReviewsSection.js), [`(marketing)/page.js`](../../web/src/app/(marketing)/page.js), [`web/src/lib/dal/reviews.js`](../../web/src/lib/dal/reviews.js), `server/src/modules/reviews/`.
* **Priority / severity:** **Medium** — User-submitted reviews currently never surface on the public marketing landing page.

#### Gap 7.2: Admin Review Moderation UI (`GET /reviews/moderation`, `PATCH /reviews/:reviewId`)
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L684) (§11.2), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L959-L1023) (§9), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md#L82-L83).
* **Documented requirement:** Authorized staff (`manage_bookings`) can view all published/unpublished reviews and suppress/publish reviews (`is_published`).
* **Current implementation status:** **Partially implemented** *(backend moderation APIs are complete; no frontend admin UI exists)*.
* **Existing implementation:** [`reviews.routes.js`](../../server/src/modules/reviews/reviews.routes.js#L52-L72) and [`reviews.service.js`](../../server/src/modules/reviews/reviews.service.js#L106-L150) implement `GET /reviews/moderation` and `PATCH /reviews/:reviewId`. `web/src/components/features/admin/` and `web/src/app/(admin)/` contain zero review moderation pages or panels (`AdminShell.js:8-17` links only to overview, bookings, schedule, pricing, rewards, courts, users, settings).
* **Remaining gap:** Frontend DAL/actions and an admin review moderation view (e.g., tab or panel under `/admin/`) calling `GET /reviews/moderation` and `PATCH /reviews/:reviewId`.
* **Dependencies / relevant areas:** `server/src/modules/reviews/`, `web/src/app/(admin)/`, `web/src/components/features/admin/`.
* **Priority / severity:** **Medium** — Moderation currently requires direct API calls; impact rises once landing-page reviews pull from DB (Gap 7.1).

---

### 3.8 Transactional Notifications (WhatsApp Outbound Types)

#### Gap 8.1: Immediate and Event-Driven Utility WhatsApp Notifications (`Booking Confirmed T=0`, `Force Majeure Cancellation`, `Phantom Booking Apology`, `Wallet Credit Issued`)
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L581) (§7.2 step 5), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L598-L609) (§8 *Automated Notification Matrix*), [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md#L112-L121) (§4.1), vs. [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L491) (§5.2 line 491), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L536) (§6.1 line 536), and [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L222) (§2.5).
* **Documented requirement:** The Notification Matrix (`02-BUSINESS-LOGIC.md` §8) and WhatsApp template reference (`01-WHATSAPP-INTEGRATION.md` §4.1) list four transactional Utility WhatsApp notifications under **"Built at launch"**:
  1. `Booking Confirmed (T=0)` + receipt (note: later notes in `02-BUSINESS-LOGIC.md` §5.2 line 491 and `03-UI-UX-SPECIFICATION.md` §2.5 line 222 reclassify this as *"planned"*).
  2. `Force Majeure Cancellation` + credit notice (§7.2 step 5, §8, `01-WHATSAPP` §4.1).
  3. `Phantom Booking Apology` + refund notice (§8, `01-WHATSAPP` §4.1; though §6.1 line 536 now notes late-capture WhatsApp messages are *"outside this flow"*).
  4. `Wallet Credit Issued` account balance update (§8, `01-WHATSAPP` §4.1).
* **Current implementation status:** **Missing** *(only `otp` in `otp.provider.js` and scheduled `reminder_t24`, `reminder_t2h`, `review_request` in `notifications` exist)*.
* **Existing implementation:** [`notifications.constants.js`](../../server/src/modules/notifications/notifications.constants.js#L7-L11) defines `NotificationType` with only `reminder_t24`, `reminder_t2h`, and `review_request`. Neither `bookings.repository.js` nor `payments.service.js` enqueues or dispatches immediate confirmation, cancellation, late-capture apology, or wallet credit WhatsApp alerts.
* **Remaining gap:** Outbox types/handlers and WhatsApp template configurations for booking confirmation (`T=0`), force-majeure cancellation (paired with Gap 4.2), late-capture apology, and manual/cancellation wallet credit notifications (or explicit spec reconciliation if intentionally omitted beyond `T=0`/phantom notes).
* **Dependencies / relevant areas:** `server/src/modules/notifications/`, `server/src/modules/bookings/`, `server/src/modules/payments/`, [`schema.prisma`](../../server/prisma/schema.prisma) (`NotificationType` enum).
* **Priority / severity:** **Medium** — Scheduled reminders & review requests exist, but instant WhatsApp receipts and cancellation/refund notices do not.

---

### 3.9 Media Storage

#### Gap 9.1: Cloudflare R2 Object Storage and Upload APIs for Court Cover Images
* **Source documentation references:** [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md#L53) (§3 Stack, §4.4 Integration Points), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#L28), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md#L134-L140), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L40) (Domain A `courts.cover_image_url`).
* **Documented requirement:** Cloudflare R2 integration (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`) for storing and serving court cover images (`courts.cover_image_url`). *(Review photo upload `reviews.photo_url` is separately documented as explicitly Deferred.)*
* **Current implementation status:** **Missing** *(database column `coverImageUrl` exists; no R2 client, env validation, or upload endpoints exist; court images currently live as static files in `web/public/court-*.png`)*.
* **Existing implementation:** `courts.coverImageUrl` exists in [`schema.prisma`](../../server/prisma/schema.prisma) and is mapped in [`normalizers.js`](../../web/src/lib/normalizers.js#L49). [`env.js`](../../server/src/config/env.js) does not read `R2_*` variables and `server/src/` has no R2 storage helper or upload routes.
* **Remaining gap:** R2 storage client, presigned URL or upload APIs for admin court cover image updates (paired with Gap 3.2), and R2 configuration/secrets.
* **Dependencies / relevant areas:** [`env.js`](../../server/src/config/env.js), `server/src/modules/venues/`, [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js).
* **Priority / severity:** **Low–Medium** — Static court assets currently serve `web/public/court-*.png`, so launch landing/booking pages render without R2 until admins edit court images dynamically.

---

## 4. Explicitly Deferred, Planned Follow-Up, and External Setup

Per strict audit constraints, these **17** items are documented as **Deferred**, **Planned Follow-Up**, or **Pending External Setup** rather than current implementation defects:

| # | Area | Feature / Requirement | Documented Classification | Source Documentation | Codebase Reality |
|---|---|---|---|---|---|
| 1 | **Notifications** | Live Meta WhatsApp Delivery and Approved Utility Templates (`reminder_t24`, `reminder_t2h`, `review_request`) | Pending Meta Setup (~30 days) | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md) §2, [`ADR-011`](../adrs/ADR-011-notifications-module.md), [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §2/§5.4 | Scheduler, outbox, transport, and `/admin/settings` toggles built; runs in `dry_run` until `NOTIFICATIONS_TRANSPORT_MODE=live` + credentials + approved templates are set |
| 2 | **Admin Auth** | Verified Resend Sender Domain and Authorized Live Delivery Check (`ADMIN_AUTH_EMAIL_MODE=resend`) | Pending External Setup | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md) §2, [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.2, [`ADR-013`](../adrs/ADR-013-admin-account-lifecycle.md) | `admin-lifecycle.service.js` outbox/worker complete and E2E-tested with simulated email; live Resend sender & smoke test pending |
| 3 | **Payments** | Live Razorpay Production Keys, Live UPI Device Verification, and Provider `refund.failed` Verification | Pending External Setup / Live Verification | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md) §2, [`02-PAYMENT-INTEGRATION.md`](../integrations/02-PAYMENT-INTEGRATION.md), [`04-RAZORPAY-TEST-SETUP.md`](../integrations/04-RAZORPAY-TEST-SETUP.md), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.4 | Core checkout, webhook queue, reconciliation & auto-refund verified in Razorpay Test Mode (capture, dismissal, failure/retry, webhook recovery, PIN, reward reveal, automatic late-capture refund); live production credentials/deploy, physical-device live UPI behavior & provider-generated `refund.failed` unverified |
| 4 | **Notifications** | WhatsApp Webhook Verification Handshake (`GET /webhooks/whatsapp`), Inbound Support Webhook, and Support Inbox | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §8, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §2.4 #6 & §5.3 | No `/webhooks/whatsapp` route in [`routes/index.js`](../../server/src/routes/index.js) |
| 5 | **Notifications / Compliance** | WhatsApp Marketing Messages (Flash Sales, Loyalty Reward Notification) and DPDP Marketing Opt-In/Opt-Out Tracking | Explicitly Deferred | [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §8, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §4.1 & §6.1–6.2, [`ADR-010`](../adrs/ADR-010-rewards-module.md), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.7 | No marketing dispatcher or marketing opt-in schema/controls |
| 6 | **Authentication** | SMS Fallback for OTP Delivery | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §5.5 | [`otp.provider.js`](../../server/src/modules/auth/otp.provider.js) supports WhatsApp Cloud API or console/test mode only |
| 7 | **Notifications** | Admin Manual Retry Action for Dead-Lettered Notifications (`failed → scheduled`) | Planned Follow-Up | [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md#L122) §2.9 | [`notifications.routes.js`](../../server/src/modules/notifications/notifications.routes.js) & [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js) provide read-only log inspection only |
| 8 | **Access Control** | Smart-Lock and Physical Door Access Validation for `access_pin` | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L401) Domain D, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L220) §2.5 | Four-digit PIN is stored on confirmation and displayed to owner while confirmed; no physical lock integration |
| 9 | **Payments** | Nightly Razorpay Settlement Report Fetch and Discrepancy Reconciliation Job | Explicitly Deferred (at ~50+ daily tx) | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2 | `reconcile-razorpay` reconciles unpaid orders/webhooks/refunds, not settlement reports |
| 10 | **Reviews / Media** | Review Selfie Photo Upload (`reviews.photo_url` R2 Upload UI and Endpoint) | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2–3, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#L682) §11.2, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#L334) §2.10, [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#L877) §9 | Column exists in schema; [`ReviewForm.js`](../../web/src/components/features/review/ReviewForm.js) omits photo upload UI |
| 11 | **Availability** | Real-Time Slot State Sync (WebSockets / Server-Sent Events) | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2–3, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §5 | Concurrency uses atomic hold validation (`SLOTS_UNAVAILABLE` on conflict) |
| 12 | **Infrastructure / Scaling** | Redis-Backed Sessions, Concurrent Refresh Grace Cache, and Distributed Rate Limiting | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §1.4, [`ADR-002`](../adrs/ADR-002-refresh-token-sessions.md), [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) §4.1–4.2 | Sessions live in PostgreSQL; concurrent refresh grace cache is single-instance in-memory |
| 13 | **Multi-Tenancy** | Multi-Venue Operational Layer, Admin Venue Switcher, and Slug-Keyed Static Venue Fallbacks | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §1–2 & §4.2, [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain B, [`03-issues-register.md`](../plans/web-modernization/03-issues-register.md) `ME-9` | Single venue resolved via [`venue.config.js`](../../web/src/config/venue.config.js) + `enrichVenueConfiguration()` in [`normalizers.js`](../../web/src/lib/normalizers.js) |
| 14 | **Booking Lifecycle** | Owner-Scoped Hold Release Endpoint (`POST /bookings/:bookingId/release`) | Explicitly Deferred / Remediation Debt | [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) §4.3 | Pending holds expire via 10-min TTL only (`expire-pending-holds`) |
| 15 | **Pricing** | Stackable Coupons (`coupons.is_stackable`) | Explicitly Deferred | [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#L352) Domain C note | Schema/service apply one coupon per booking after unit modifiers |
| 16 | **Web DX and Testing** | Web Modernization Tooling and Testing Expansion (Prettier, Husky, lint-staged, `checkJs`/`tsc --noEmit`, Vitest/RTL, Customer OTP/RBAC-Staff E2E, `useReportWebVitals`/`@next/bundle-analyzer`, `.github/workflows` CI) | Intentionally Deferred (`Phases 6–7`) / Partial | [`web-modernization/README.md`](../plans/web-modernization/README.md), [`06-implementation-plan.md`](../plans/web-modernization/06-implementation-plan.md) Phases 3.8 & 6–7 | ESLint + `@/app/*` boundary rule, `node:test` (102 tests), and 4 Playwright specs (`admin-desktop-audit`, `admin-lifecycle`, `admin-operations`, `razorpay-checkout`) exist; `.github/` does not exist; `jsconfig.json` lacks `checkJs`; `web/package.json` lacks `format` & `tsc` scripts |
| 17 | **Production Ops** | Production Deployment, Structured Log Sink, Uptime/Error Monitoring, Audit Events, and CI/CD Pipeline | Planned Pre-Launch Ops | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md) §2–3, [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md) | Not yet provisioned in repository or CI |

---

## 5. Verification Performed in This Audit

* **Documentation Coverage:** Inspected all `.md` and `.txt` files across `README.md`, `llms.txt`, `docs/` (product specs, API/DB specs, ADRs 001–014, integrations, operations, AI context, web modernization plans, prompts, archive, audits), `server/README.md`, and `web/README.md`.
* **Source Code Cross-Verification:** Inspected `server/prisma/schema.prisma`, `server/prisma/seed.mjs`, `server/src/app.js`, `server.js`, `routes/index.js`, `config/env.js`, all feature modules (`auth`, `users`, `venues`, `bookings`, `payments`, `reviews`, `rewards`, `notifications`, `openapi`, `health`), `server/scripts/*`, `web/src/proxy.js`, `web/src/lib/{rbac,dal,actions,services,normalizers}.js`, all `(marketing)`, `(booking)`, `(auth)`, `(dashboard)`, `(admin)` pages/components, `web/e2e/*.spec.js`, `web/package.json`, `web/jsconfig.json`, `web/eslint.config.mjs`.
* **Commands Executed:**
  * `web`: `npm run test` → **102 passed, 0 failed, 0 skipped**; `npm run lint` → **exited 0**.
  * `server`: `npm run test:unit` → **159 passed, 3 failed** (all 3 failures in [`bookings-repository.test.js`](../../server/tests/unit/bookings-repository.test.js) [2] and [`users-repository.test.js`](../../server/tests/unit/users-repository.test.js) [1] threw `PrismaClientKnownRequestError` on `prisma.user.create()` because no local PostgreSQL test database instance was running).
  * Not run: `server` integration suite (`npm run test:integration`), `web` Next.js production build, and Playwright E2E specs (`web/e2e/`) — require a live PostgreSQL database (`_test` / `_lifecycle`) and build environment.

---

## 6. Mandatory Post-Implementation Finalization Phases

> **Mandatory Execution Sequencing:**  
> Both finalization phases below are mandatory post-implementation requirements and **must be executed only after all outstanding feature implementation requirements in Section 3 are complete**. They are excluded from the current gap counts in Section 1 and must not be investigated, executed, or used to trigger cleanup, database resets, or finalization testing prior to feature completion.

### 6.1 Phase 1: Complete Legacy Cleanup & Database Reset
* **Prerequisite Gate:** All outstanding Section 3 implementation requirements are complete.
* **Codebase Cleanup:** Completely remove obsolete and unnecessary legacy code, replaced implementations, backward-compatibility layers, aliases, duplicate functionality, unused dependencies, outdated configurations, and development artifacts. Because the project is still under development and is not live, do not retain unnecessary legacy implementations or backward compatibility.
* **Database Reset & Verification:** Clean up obsolete database structures and development data, reset and reinitialize the development database using the appropriate migration and seed scripts, and verify that the final database schema and seeded state reflect the completed application.

### 6.2 Phase 2: Comprehensive End-to-End Testing
* **Prerequisite Gate:** Phase 1 (Section 6.1) legacy cleanup and database reset are complete.
* **Full Verification Scope:** Exercise every implemented feature, applicable user role, complete user workflow, scenario, condition, and relevant edge case across backend, frontend, API, database, permissions, validations, success and failure scenarios, responsive layouts, and supported browsers using unit tests, integration tests, Playwright automation, and live browser interactions.
* **Issue Resolution & Exit Criteria:** Resolve all discovered issues and repeat testing until all critical workflows pass, documenting any remaining limitations explicitly.
