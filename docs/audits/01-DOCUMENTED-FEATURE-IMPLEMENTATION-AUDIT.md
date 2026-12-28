# Documented Feature Implementation Audit and End-User Gap Analysis — Pickleball Platform

> **Scope and Consolidation Notice**
>
> This audit consolidates the outstanding product gaps, approved admin dashboard changes, planned follow-up, and pending external setup for the Pickleball platform. Section 3 records implementation findings against the relevant specifications and source files. Sections 5 and 6 record the verification performed and the work required before finalization.

---

## 1. Summary Inventory Counts

| Classification | Count | Scope Notes |
|---|---:|---|
| **Approved Admin Dashboard Work (Active Scope)** | **6** | Gaps 1.4, 3.4–3.5, 4.4, 5.4 and 10.1, tracked in items 26–31 in Section 4 |
| **Deferred Feature Work** | **8** | Section 3, grouped into items 18–25 in Section 4 |
| **Explicitly Deferred / Planned / External Ops** | **17** | Items 1–17 in Section 4 |
| **Total Outstanding Items** | **31** | Each row in Section 4 counts once |

---

## 2. Prior Audit Consolidation and Status Corrections

### 2.1 Scope and Tracking

Section 3 retains the original gap identifiers for cross-references. The six approved admin dashboard items are pending implementation. Each entry records its source references, current status, remaining work, relevant dependencies and priority.

* **Implemented admin workflows** — Overview links use matching booking groups. Schedule and pricing editors check revisions. Rewards supports configuration windows. Notifications shows the transport mode and filters dispatch activity by type and status. See [`ADR-017`](../adrs/ADR-017-admin-workflows.md).
* **Completed administrator documentation** — Administration → Documentation provides 25 searchable topics with control references and 43 authenticated screenshots. The guide follows current venue permissions and includes the access and recovery flows. See [`ADR-018`](../adrs/ADR-018-admin-documentation.md).

Before public launch, verify live provider delivery and payments (items 1–3), production readiness (item 17) and static testimonials (item 20).

### 2.2 Corrections Made to Prior Audit Assessments

* **Customer directory scope** — Exact phone lookup and the administrator account directory are implemented. A venue-scoped customer directory is new work (Gap 1.4).
* **Court management and block status** — Court editing and block creation and release are implemented. The approved scope reduces court statuses to Active and Offline (Gap 3.5) and withdraws Court Blocks from product scope (Gap 4.4).
* **Availability status contract** — The public API specification lists booking-ledger blocks as the source of `blocked`. The calendar also returns `blocked` for timed schedule exceptions (Gap 3.4).
* **Pricing status and subtotal meaning** — Coupon and pricing rule management are implemented. Base-rate management is missing. Booking writes store the adjusted subtotal before coupons and tax in `bookings.base_amount`. The database specification describes the sum before modifiers (Gap 5.4).

---

## 3. Feature Implementation Register

The approved current scope covers Gaps 1.4, 3.4–3.5, 4.4, 5.4 and 10.1. Eight feature gaps remain deferred. Item 19 covers the remaining checkout presentation work in Gap 6.3.

### 3.1 Admin Authentication and User Management

#### Gap 1.4: Venue-Scoped Customer Directory (`/admin/users`) — Missing

* **Source documentation references** — [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#103-basic-admin-reporting-launch) (§10.3), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#user-management) (§10 *User Management*), and [`ADR-016`](../adrs/ADR-016-admin-user-management.md).
* **Documented requirement** — Managers and Super Admins can browse eligible customers at the selected venue. Staff retain exact mobile number lookup.
* **Current implementation status** — **Missing** (customer directory). Exact phone lookup and the administrator account directory are complete.
* **Existing implementation** — The customer lookup API requires a normalized Indian mobile number and returns at most one match. The customer must have a phone and a non-block booking relationship with the selected venue. The lookup excludes deleted accounts and customers without a venue booking relationship. Booking, reward, and wallet histories have their own permission checks and support pagination. Operators with `manage_courts` can use the separate administrator account directory with role and status filters. See [`admin-users.routes.js`](../../server/src/modules/users/admin-users.routes.js), [`admin-users.service.js`](../../server/src/modules/users/admin-users.service.js), and [`admin-accounts.service.js`](../../server/src/modules/auth/admin-accounts.service.js).
* **Remaining gap** — Add server-side pagination, name search, exact phone lookup, and filters for phone verification and last venue booking. Show the customer’s name, masked phone, verification state, and last venue booking, with access to the existing details. Apply the current venue authorization and customer relationship rules. Preserve cross-venue checks for wallet and phone operations, keep personal search terms out of browser URLs, and verify ingress redaction. See [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email).
* **Dependencies / relevant areas** — `server/src/modules/users/`, [`CustomerManager.js`](../../web/src/components/features/admin/CustomerManager.js) and [`UsersManager.js`](../../web/src/components/features/admin/UsersManager.js).
* **Priority / severity** — **Unassigned**.

---

### 3.3 Venue, Courts, and Scheduling

#### Gap 3.3: Admin Venue Settings API and UI (`PATCH /venues/:id` — Rollover, Advance Window, Tax Rate, Contact Info) — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§3.3, §4.2), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain A `venues`).
* **Documented requirement:** Authorized admins (`manage_venues` — `super_admin`) can update venue-level operational settings including `rollover_time`, `advance_booking_days`, `tax_rate`, and facility contact information via REST API (`PATCH /venues/:id`) and a venue configuration screen.
* **Current implementation status:** **Partially implemented**. The venue configuration form and venue update endpoint are missing.
* **Existing implementation:** [`venues.routes.js`](../../server/src/modules/venues/venues.routes.js) lacks a `PATCH` route. The tax rate comes from `BOOKING_TAX_RATE` in [`env.js`](../../server/src/config/env.js), so per-venue tax changes require a persistence decision.
* **Remaining gap:** Add `PATCH /venues/:id` and a venue configuration form. Invalidate the `venue:<slug>` cache tag after edits. Decide whether to store tax rates per venue.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`schema.prisma`](../../server/prisma/schema.prisma).
* **Priority / severity:** **Medium** — Operators need database edits for venue fields and an environment change for tax configuration.

#### Gap 3.4: Schedule Exception Status and Effective Hours in Booking UI — Partially Implemented

* **Source documentation references** — [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#3-scheduling-system) (§3), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#6-scheduling--availability-endpoints) (§6), and [`ADR-014`](../adrs/ADR-014-admin-calendar-consistency.md).
* **Documented requirement** — Communicate the effect of exceptions from `/admin/schedule?tab=exceptions` on `/venues/besa-nagpur/book` within the existing admin and customer UI structure and design.
* **Current implementation status** — **Partially implemented**. The calendar enforces exceptions. The booking UI lacks specific closure and modified-hours explanations, and the admin editor accepts modified hours too short for one slot.
* **Existing implementation** — Court-specific and venue-wide closures return empty slot arrays, leaving headings with no buttons or explanation. The generic empty message only appears when the entire court list is empty. Modified hours omit slots outside the effective window. Timed schedule exceptions and booking-ledger blocks both return `blocked`, which the grid labels **Closed**. Weekly operating hours already require enough time for one full slot. See [`admin-calendar.service.js`](../../server/src/modules/venues/admin-calendar.service.js), [`venue-calendar.js`](../../server/src/modules/venues/venue-calendar.js) and [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js).
* **Remaining gap** — Pass effective hours and public-safe reasons to the existing booking layout. Show **Venue closed on this date** for a venue closure and keep the date picker usable. Show **Closed** in an affected court’s section and keep other eligible courts bookable. Show **Modified hours** with the effective opening and closing times. Show **Blocked** on disabled slots affected by a timed schedule exception and **Unavailable** with a short explanation when no usable schedule or full slot exists. Keep internal exception notes private. Validate that modified hours fit a full slot and identify affected courts when a venue-wide exception spans different slot durations. Preserve the grid, selection rules, closure precedence, and checks against committed bookings and live holds. Update the availability API documentation to reflect the approved behavior and removal of booking-ledger blocks (Gap 4.4).
* **Dependencies / relevant areas** — `server/src/modules/venues/`, [`ScheduleManager.js`](../../web/src/components/features/admin/ScheduleManager.js) and [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js).
* **Priority / severity** — **Unassigned**.

#### Gap 3.5: Admin Court Status Simplification (Active and Offline) — Approved Scope Change

* **Source documentation references** — [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#court-management) (§10 *Court Management*) and [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md#courts) (Domain A `courts`).
* **Documented requirement** — Use exactly two court statuses in `/admin/courts` and its API, **Active** (`active`) and **Offline** (`offline`). The approved scope excludes a replacement reason field and additional statuses.
* **Current implementation status** — **Implemented** (three-status model). Two-status simplification is pending.
* **Existing implementation** — Maintenance and Offline both prevent new reservations until reactivation and use the same conflict checks for ongoing or future sessions and live holds. Maintenance provides a distinction in labels, inventory counts, API values and audit history. There is no separate maintenance reservation workflow or automatic reopening. See [`admin-courts.service.js`](../../server/src/modules/venues/admin-courts.service.js) and [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js).
* **Remaining gap** — Remove Maintenance from the editor, counts, enum and related references. Use Offline for an operational shutdown until reactivation and Date Exceptions for date-specific interruptions. Preserve the current protections for customer commitments.
* **Dependencies / relevant areas** — `server/src/modules/venues/`, [`schema.prisma`](../../server/prisma/schema.prisma) and [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js).
* **Priority / severity** — **Unassigned**.

---

### 3.4 Admin Bookings and Overview Analytics

#### Gap 4.4: Administrative Court Blocks (`admin_block`) — Approved Removal

* **Source documentation references** — [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#64-manual-admin-block) (§6.4), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#booking-management) (§10 *Booking Management*), and [`ADR-017`](../adrs/ADR-017-admin-workflows.md).
* **Scope decision** — Remove Court Blocks from product scope for all roles. Use Date Exceptions for planned interruptions under existing schedule permissions and capacity semantics.
* **Current implementation status** — **Implemented, pending removal**. Court block creation and release are available at `/admin/bookings?tab=blocks`.
* **Existing implementation** — A block reserves a contiguous range of existing slots on selected courts and records a zero-value booking-ledger entry with actor, reason and release history. Staff are seeded with `manage_bookings` and can create and release blocks. Chromium verified Staff block creation. Staff lack `edit_schedule`, which Date Exceptions require. Date Exceptions change the calendar for one court or all courts and support full closures, modified hours and timed blocks. Booking-ledger blocks remain in the utilization denominator. Timed schedule blocks and closures reduce that capacity. See [`seed.mjs`](../../server/prisma/seed.mjs), [`admin-bookings.routes.js`](../../server/src/modules/bookings/admin-bookings.routes.js), [`admin-calendar.routes.js`](../../server/src/modules/venues/admin-calendar.routes.js) and [utilization rules](../product/02-BUSINESS-LOGIC.md#1032-operational-metrics).
* **Remaining gap** — Remove the Court blocks tab, creation and release actions and endpoints, block-only booking type and status, filters and groups, overview and court links, block-only fixtures and tests, and product, API and guide references. Remove block-only reservation, availability and reporting logic. Maintain ordinary booking and walk-in behavior and protections for live holds. Remove every block entry point, including history and API access. Staff lose block creation and release.
* **Dependencies / relevant areas** — `server/src/modules/bookings/`, `server/src/modules/venues/`, [`schema.prisma`](../../server/prisma/schema.prisma) and [`BookingsManager.js`](../../web/src/components/features/admin/BookingsManager.js).
* **Priority / severity** — **Unassigned**.

---

### 3.5 Promotions, Coupons, and Dynamic Pricing

#### Gap 5.4: Admin Base Court Rates and Effective Price Preview (`/admin/pricing`) — Partially Implemented

* **Source documentation references** — [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md#4-pricing-engine-waterfall-logic) (§4), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md#pricing-management) (§10 *Pricing Management*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md), and [`ADR-015`](../adrs/ADR-015-venue-pricing-and-coupon-redemption.md).
* **Documented requirement** — Operators with `edit_pricing` can view and edit each court’s base rate in **₹ per slot**, with revision checks and an audit entry. The dashboard shows **Base rates**, **Price adjustments** and **Coupons** in that order, and previews the effective price for a selected court, date and start time.
* **Current implementation status** — **Partially implemented**. Pricing rules and coupon management are available. The dashboard and API lack base-rate management, and the dashboard lacks an effective-price preview.
* **Existing implementation** — The seed sets one `base_prices` row per court. In the scratch venue, Court 1 cost ₹500 per slot and Court 2 cost ₹550, with zero `pricing_rules` entries. Rates are independent of the Pricing Rules list, and rerunning the seed validates configured data without changing those rates. The engine applies matching flat and percentage rules in priority order to the running price for each slot. Rule criteria can include court, weekday, venue-local start time and court environment. The engine sums adjusted prices, applies the coupon and calculates tax. Online checkout and cash walk-ins share the calculation. Changes affect new quotes. Existing holds keep the stored amounts and coupon eligibility is checked again at confirmation. A missing base rate on one active court fails the full venue availability response for that date. **Flash sale** is a recurring negative adjustment within matching time windows and has no calendar expiry. See [`seed-courts.mjs`](../../server/prisma/seed-courts.mjs), [`seed.mjs`](../../server/prisma/seed.mjs), [`booking-pricing.service.js`](../../server/src/modules/bookings/booking-pricing.service.js) and [`pricing-rules.js`](../../server/src/modules/venues/pricing-rules.js).
* **Remaining gap** — Add the base-rate editor and API with the existing authorization, revision and audit conventions. Retain per-slot pricing, which does not prorate when slot duration changes. Add effective-price preview, surface missing or invalid rates to operators, and prevent the affected court from becoming bookable with an invalid rate. Rename **Flash sale** to **Timed discount** and make recurrence explicit. Date-bound promotions require a separate decision on purchase dates and booked session dates. Correct the specification for `bookings.base_amount` to describe the adjusted subtotal before coupon and tax. See [`bookings.service.js`](../../server/src/modules/bookings/bookings.service.js).
* **Dependencies / relevant areas** — `server/src/modules/venues/`, `server/src/modules/bookings/`, [`schema.prisma`](../../server/prisma/schema.prisma) and [`PricingManager.js`](../../web/src/components/features/admin/PricingManager.js).
* **Priority / severity** — **Unassigned**.

---

### 3.6 Customer Booking, Checkout, and Dashboard UI

#### Gap 6.1: Checkout Wallet Credit Toggle — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§5.2 Step 4), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.2 Section 5) and [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** When an authenticated customer has `wallet_balance > 0`, offer a **wallet credit toggle** in the booking summary and checkout confirmation step. Pass the customer’s choice as `use_wallet_credits`.
* **Current implementation status:** **Deferred**. Checkout applies wallet credits automatically without a toggle.
* **Existing implementation:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L290-L293) hardcodes `useWalletCredits: true` for both checkout paths. [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js) and [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js) lack a switch.
* **Deferred work:** Add the toggle to `OrderSummary` and `AuthFlow` when `walletBalance > 0`. Pass its value to both `checkoutBookingAction` and `confirmHeldBookingAction`.
* **Dependencies / relevant areas:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), [`bookingEngine.js`](../../web/src/lib/bookingEngine.js).
* **Priority / severity:** **Medium** — Users cannot opt out of spending wallet credits on a given booking.

#### Gap 6.2: Two-Checkbox Mandatory Waiver UI with Explicit Time Confirmation — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§5.2 Step 4), [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§6.3), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** Checkout must present **two separate mandatory checkboxes**: (1) explicit booking-time confirmation (`"I confirm my booking is for [full time string] and understand it is non-refundable."`) and (2) Terms & Liability Waiver acceptance (`"I accept the Terms & Conditions and Liability Waiver."`).
* **Current implementation status:** **Deferred**. A single checkbox controls both acknowledgements.
* **Existing implementation:** [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js) renders one `<WaiverCheckbox>` that sets both `{ time: v, policy: v }`, without including the full session date/time string in the confirmation checkbox copy.
* **Deferred work:** Split the waiver in `AuthFlow.js` into two independent checkboxes. Include the full session date and time in the first label.
* **Dependencies / relevant areas:** [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js), [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js).
* **Priority / severity:** **Low–Medium** — Customers need to confirm the exact session time separately from the waiver.

#### Gap 6.3: Booking Summary Collapsible Per-Unit Breakdown, Calendar Picker Icon, and Court Toggle Cards — Deferred
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.2 Sections 2–5), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** Booking page specifies (a) a calendar icon opening a full-date picker on the date strip (§2.2 #2), (b) court selection cards with checkboxes/toggles above the slot grid (§2.2 #3), and (c) a collapsible per-unit price breakdown in Summary & Checkout (§2.2 #5, §2.4).
* **Current implementation status:** **Deferred**. The calendar trigger, court toggles and collapsible unit breakdown remain outstanding.
* **Existing implementation:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js) omits `onCalendarOpen`, so [`DatePicker.js`](../../web/src/components/features/booking/DatePicker.js#L27-L31) hides the calendar button. [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js) lacks court toggles. The summary and checkout omit the collapsible list of `units` from the price preview.
* **Deferred work:** Add a collapsible per-slot price breakdown to the summary and checkout. Confirm whether the calendar popup and court toggle cards are still required before adding them.
* **Dependencies / relevant areas:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js), [`DatePicker.js`](../../web/src/components/features/booking/DatePicker.js), [`SlotGrid.js`](../../web/src/components/features/booking/SlotGrid.js), [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js), [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js).
* **Priority / severity:** **Low** — Presentation changes to the booking and checkout screens.

---

### 3.7 Reviews and Landing Page

#### Gap 7.1: Landing Page Player Reviews Sourced from Database (`reviews` Table) — Deferred
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.1 #5 *Player Reviews*).
* **Documented requirement:** The landing page's Player Reviews section must display star ratings and quoted review cards **sourced from the `reviews` table (`is_published = true`)**.
* **Current implementation status:** **Missing**. Dynamic public review publication is deferred together with Gap 7.2. Verify static testimonials before public launch.
* **Existing implementation:** [`ReviewsSection.js`](../../web/src/components/features/landing/ReviewsSection.js) hardcodes six placeholder testimonials. [`reviews.js`](../../web/src/lib/dal/reviews.js) lacks a public review read.
* **Remaining gap:** Resolve the active venue ID, add a DAL read for `GET /api/v1/reviews?venue_id=` and pass the published reviews to `ReviewsSection` with empty and error states.
* **Dependencies / relevant areas:** [`ReviewsSection.js`](../../web/src/components/features/landing/ReviewsSection.js), [`(marketing)/page.js`](../../web/src/app/(marketing)/page.js), [`web/src/lib/dal/reviews.js`](../../web/src/lib/dal/reviews.js), `server/src/modules/reviews/`.
* **Priority / severity:** **Medium** — Visitors cannot see published player reviews on the landing page.

#### Gap 7.2: Admin Review Moderation UI (`GET /reviews/moderation`, `PATCH /reviews/:reviewId`) — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§11.2), [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) (§9), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md).
* **Documented requirement:** Authorized staff (`manage_bookings`) can view all published/unpublished reviews and suppress/publish reviews (`is_published`).
* **Current implementation status:** **Partially implemented**. The moderation UI is deferred together with dynamic public review publication.
* **Existing implementation:** The admin area lacks a moderation screen for the protected endpoints in [`reviews.routes.js`](../../server/src/modules/reviews/reviews.routes.js).
* **Remaining gap:** Add a moderation view under `/admin/` with a DAL read for `GET /reviews/moderation` and an action for `PATCH /reviews/:reviewId`.
* **Dependencies / relevant areas:** `server/src/modules/reviews/`, `web/src/app/(admin)/`, `web/src/components/features/admin/`.
* **Priority / severity:** **Medium** — Staff need a moderation screen before dynamic public reviews launch (Gap 7.1).

---

### 3.8 Transactional Notifications (WhatsApp Outbound Types)

#### Gap 8.1: Additional Immediate and Event-Driven Utility WhatsApp Notifications — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§7.2, §8 *Automated Notification Matrix*), [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md#41-template-category-reference) (§4.1), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#deferred-feature-work).
* **Deferred scope:** Additional utility messages for booking confirmation (T=0), force-majeure cancellation, late-capture refunds and cancellation-related wallet credits.
* **Current implementation status:** **Partially implemented**. The additional event types are deferred until live activation of the templates in item 1.
* **Existing implementation:** [`notifications.constants.js`](../../server/src/modules/notifications/notifications.constants.js) lacks event types for these automatic notices.
* **Remaining gap (deferred):** After live verification, add outbox types, handlers and approved WhatsApp templates for these events.
* **Dependencies / relevant areas:** `server/src/modules/notifications/`, `server/src/modules/bookings/`, `server/src/modules/payments/`, [`schema.prisma`](../../server/prisma/schema.prisma) (`NotificationType` enum).
* **Priority / severity:** **Medium** — Customers lack immediate WhatsApp receipts and cancellation or refund notices.

---

### 3.9 Media Storage

#### Gap 9.1: Cloudflare R2 Object Storage and Upload APIs for Court Cover Images — Deferred
* **Source documentation references:** [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) (§3 Stack, §4.4 Integration Points), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain A `courts.cover_image_url`).
* **Documented requirement:** Cloudflare R2 integration (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`) for storing and serving court cover images (`courts.cover_image_url`). Review photo uploads are deferred under item 10.
* **Current implementation status:** **Missing**. Storage integration and dynamic court uploads are deferred.
* **Existing implementation:** [`env.js`](../../server/src/config/env.js) lacks validation for `R2_*` variables. The server lacks an R2 client and upload routes.
* **Remaining gap:** Configure R2 credentials and storage, add presigned URL or upload APIs and allow operators to replace court cover images in `/admin/courts`.
* **Dependencies / relevant areas:** [`env.js`](../../server/src/config/env.js), `server/src/modules/venues/`, [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js).
* **Priority / severity:** **Low–Medium** — Operators cannot replace static court images through the admin UI.

---

### 3.10 Shared UI Feedback

#### Gap 10.1: Accessible Toast Feedback for Admin and Customer Workflows — Missing

* **Source documentation references** — [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md), [`ADR-WEB-current-web-architecture.md`](../adrs/ADR-WEB-current-web-architecture.md) and [`ADR-011`](../adrs/ADR-011-notifications-module.md) for the separate outbound notification workflow.
* **Documented requirement** — Provide one accessible toast host for short action confirmations, starting with admin workflows. Keep validation, recovery actions, revision conflicts, OTP prompts, payment outcomes and page-level errors visible in context.
* **Current implementation status** — **Missing** (shared toast host). The shared `FormAlert` already provides inline accessibility roles for errors and status messages.
* **Existing implementation** — Admin feedback is handled within bookings and walk-ins, schedule and court edits, pricing and coupons, invitations and account management, customer credits and phone changes, rewards, and notification settings. Block feedback retires with Gap 4.4. Customer feedback is handled within sign-in and onboarding, profile, booking and checkout, reviews, and rewards. The Notifications dashboard manages outbound dispatch. See [`Form.js`](../../web/src/components/shared/Form.js) and [root layout](../../web/src/app/layout.js).
* **Remaining gap** — Add the shared host and use it for suitable admin confirmations, especially when an editor closes or a list refreshes. Verify announcements, dismissal, focus behavior and duplicate messages before adopting the same pattern for suitable customer-facing confirmations.
* **Dependencies / relevant areas** — `web/src/components/shared/`, `web/src/components/features/` and [root layout](../../web/src/app/layout.js).
* **Priority / severity** — **Unassigned**.

---

## 4. Outstanding Work, Planned Follow-Up, and External Setup

These **31** items cover deferred work, approved follow-up, and pending external setup. Items 18–25 reference the deferred gaps in Section 3. Items 26–31 reference the approved admin dashboard gaps in their respective product areas.

| # | Area | Feature / Requirement | Documented Classification | Source Documentation | Outstanding Work |
|---|---|---|---|---|---|
| 1 | **Notifications / OTP** | Live Meta WhatsApp Delivery and Approved Templates (authentication, `reminder_t24`, `reminder_t2h`, `review_request`, `wallet_credit_issued`) | Pending Activation | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`ADR-011`](../adrs/ADR-011-notifications-module.md), [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) | Authorize live test recipients, configure Meta credentials and approved templates, activate OTP production mode and notification live mode separately, and verify delivery. Set up production OTP monitoring and alerts. |
| 2 | **Admin Auth** | Verified Resend Sender Domain and Authorized Live Delivery Check (`ADMIN_AUTH_EMAIL_MODE=resend`) | Pending Verification | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.2, [`ADR-013`](../adrs/ADR-013-admin-account-lifecycle.md) | Verify the Resend sender domain and record authorized live invitation and recovery delivery checks. |
| 3 | **Payments** | Live Razorpay Production Keys, Live UPI Device Verification, and Provider `refund.failed` Verification | Pending External Setup / Live Verification | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#pending-activation-of-existing-integrations), [`02-PAYMENT-INTEGRATION.md`](../integrations/02-PAYMENT-INTEGRATION.md), [`04-RAZORPAY-TEST-SETUP.md`](../integrations/04-RAZORPAY-TEST-SETUP.md), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.4 | Configure production credentials, deploy the merchant endpoint, verify live UPI on a physical device and confirm handling of a provider-generated `refund.failed` event. |
| 4 | **Notifications** | WhatsApp Webhook Verification Handshake (`GET /webhooks/whatsapp`), Inbound Support Webhook, and Support Inbox | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §8, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §2.4 #6 & §5.3 | Add the verification handshake, inbound webhook route and support inbox. |
| 5 | **Notifications / Compliance** | WhatsApp Marketing Messages (Flash Sales, Loyalty Reward Notification) and DPDP Marketing Opt-In/Opt-Out Tracking | Explicitly Deferred | [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §8, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §4.1 & §6.1–6.2, [`ADR-010`](../adrs/ADR-010-rewards-module.md), [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.7 | Add marketing consent records, opt-in and opt-out controls, and a dispatcher for approved marketing messages. |
| 6 | **Authentication** | SMS Fallback for OTP Delivery | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`01-WHATSAPP-INTEGRATION.md`](../integrations/01-WHATSAPP-INTEGRATION.md) §5.5 | Add an SMS provider and fallback logic for WhatsApp OTP delivery failures. |
| 7 | **Notifications** | Admin Manual Retry Action for Dead-Lettered Notifications (`failed → scheduled`) | Planned Follow-Up | [`03-IMPLEMENTATION-STATUS.md`](../ai/03-IMPLEMENTATION-STATUS.md) §2.9 | Add a manual retry action to the notification log and a protected endpoint for the `failed → scheduled` transition. |
| 8 | **Access Control** | Smart-Lock and Physical Door Access Validation for `access_pin` | Explicitly Deferred | [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain D, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §2.5 | Integrate physical door access with booking PIN validation. |
| 9 | **Payments** | Nightly Razorpay Settlement Report Fetch and Discrepancy Reconciliation Job | Explicitly Deferred (at ~50+ daily tx) | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2 | Fetch settlement reports nightly and reconcile discrepancies once transaction volume warrants it. |
| 10 | **Reviews / Media** | Review Selfie Photo Upload (`reviews.photo_url` R2 Upload UI and Endpoint) | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2–3, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §11.2, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §2.10, [`02-API-SPECIFICATION.md`](../specs/02-API-SPECIFICATION.md) §9 | Add an R2 upload endpoint and a photo picker in [`ReviewForm.js`](../../web/src/components/features/review/ReviewForm.js). |
| 11 | **Availability** | Real-Time Slot State Sync (WebSockets / Server-Sent Events) | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2–3, [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) §5 | Propagate slot availability changes to booking clients in real time. |
| 12 | **Infrastructure / Scaling** | Redis-Backed Sessions, Multi-Instance Refresh Verification, and Distributed Rate Limiting | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §2, [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) §1.4, [`ADR-002`](../adrs/ADR-002-refresh-token-sessions.md), [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) §4.1–4.2 | Introduce shared session and rate-limit storage and verify concurrent refresh behavior across API instances. |
| 13 | **Multi-Tenancy** | Multi-Venue Operational Layer, Admin Venue Switcher, and Slug-Keyed Static Venue Fallbacks | Explicitly Deferred | [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) §1–2 & §4.2, [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain B, [Web architecture](../adrs/ADR-WEB-current-web-architecture.md#deferred-web-responsibilities) | Add venue switching for administrators and support slug-specific fallback data for multiple venues. |
| 14 | **Booking Lifecycle** | Owner-Scoped Hold Release Endpoint (`POST /bookings/:bookingId/release`) | Explicitly Deferred / Remediation Debt | [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) §4.3 | Allow customers to release their own pending holds when discarding checkout. Without an explicit release, abandoned holds wait for the 10-minute expiry. |
| 15 | **Pricing** | Stackable Coupons (`coupons.is_stackable`) | Explicitly Deferred | [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) Domain C note | Define coupon stacking rules and add the corresponding schema and pricing changes. |
| 16 | **Web DX and Testing** | Web Modernization Tooling and Testing Expansion (Prettier, Husky, lint-staged, `checkJs`/`tsc --noEmit`, Vitest/RTL, `useReportWebVitals`/`@next/bundle-analyzer`, `.github/workflows` CI) | Intentionally Deferred | [Web architecture decisions](../adrs/ADR-WEB-current-web-architecture.md) | Add formatting and pre-commit checks, JavaScript type checks, component tests, performance instrumentation and CI workflows. |
| 17 | **Production Ops** | Deployment, health, HTTPS, backup/restore, monitoring and CI/CD | Essential launch verification; advanced tooling deferred | [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md#production-readiness-and-future-tooling), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md), [`04-ISSUES-AND-DEBT.md`](../ai/04-ISSUES-AND-DEBT.md) | Confirm runtime capacity, production secrets, domains, HTTPS, ingress log redaction, coordinated database rollout, application health and backup/restore. Plan advanced monitoring, structured log sinks and CI/CD automation for a later phase. |
| 18 | **Venue Management** | Operator-editable venue settings | Deferred (Gap 3.3) | [Gap 3.3](#gap-33-admin-venue-settings-api-and-ui-patch-venuesid--rollover-advance-window-tax-rate-contact-info--deferred) | Add venue configuration controls and an update endpoint. |
| 19 | **Booking UI** | Collapsible per-unit summary, additional date picker, court toggle cards | Deferred (Gap 6.3) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md) §§2.2–2.4 | Add the collapsible unit breakdown, decide on the calendar trigger and court cards. |
| 20 | **Reviews** | Database-backed landing page reviews | Deferred (Gap 7.1) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md#21-landing-page) §2.1 | Verify static testimonials before public launch. Add a public review read and display published reviews with empty and error states. |
| 21 | **Reviews** | Admin review moderation UI | Deferred (Gap 7.2) | [API specification](../specs/02-API-SPECIFICATION.md) §9 | Add an admin view and actions for listing, publishing and suppressing reviews. |
| 22 | **Notifications** | Additional immediate booking, cancellation and refund notices | Deferred (Gap 8.1) | [Business logic](../product/02-BUSINESS-LOGIC.md) §8, [WhatsApp integration](../integrations/01-WHATSAPP-INTEGRATION.md) §4.1 | Add outbox types, handlers and templates for booking confirmation, cancellation, late-capture refunds and cancellation-related credits. |
| 23 | **Media** | R2 integration and dynamic court image uploads | Deferred (Gap 9.1) | [Product overview](../product/01-PROJECT-OVERVIEW.md) §2, [database schema](../specs/01-DATABASE-SCHEMA.md) `courts` | Configure R2 and add court image replacement. Review photo uploads are tracked in item 10. |
| 24 | **Booking UI** | Customer choice to apply wallet credits at checkout | Deferred (Gap 6.1) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md) §§2.2–2.4, [Business logic](../product/02-BUSINESS-LOGIC.md) §§5.2, 7.2 | Allow customers to opt out of applying wallet credits. |
| 25 | **Booking UI** | Independent booking-time confirmation and waiver-policy acknowledgement controls | Deferred (Gap 6.2) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md) §2.4, [Business logic](../product/02-BUSINESS-LOGIC.md) §§5.2, 6.3 | Require separate booking-time and policy acknowledgements with the full session time in the confirmation text. |
| 26 | **UI Feedback** | Shared accessible toasts | Approved Follow-Up (Gap 10.1) | [Gap 10.1](#gap-101-accessible-toast-feedback-for-admin-and-customer-workflows--missing) | Start with admin confirmations and retain contextual feedback for validation and recovery. |
| 27 | **Customer Management** | Venue-scoped customer directory | Approved Follow-Up (Gap 1.4) | [Gap 1.4](#gap-14-venue-scoped-customer-directory-adminusers--missing) | Add search, filters, and pagination for Managers and Super Admins. Retain Staff phone lookup. |
| 28 | **Schedule / Booking UI** | Availability explanations and modified-hours validation | Approved Follow-Up (Gap 3.4) | [Gap 3.4](#gap-34-schedule-exception-status-and-effective-hours-in-booking-ui--partially-implemented) | Explain closures and effective hours in the existing layout, and validate that the modified window fits a full slot. |
| 29 | **Courts** | Active and Offline statuses | Approved Scope Change (Gap 3.5) | [Gap 3.5](#gap-35-admin-court-status-simplification-active-and-offline--approved-scope-change) | Remove Maintenance and retain the existing reservation conflict checks. |
| 30 | **Bookings** | Remove Court Blocks | Approved Removal (Gap 4.4) | [Gap 4.4](#gap-44-administrative-court-blocks-admin_block--approved-removal) | Remove booking-ledger blocks and their UI, API, model, reporting, and documentation references. Retain Date Exceptions. |
| 31 | **Pricing** | Base-rate management and clear adjustments | Approved Follow-Up (Gap 5.4) | [Gap 5.4](#gap-54-admin-base-court-rates-and-effective-price-preview-adminpricing--partially-implemented) | Add per-slot base-rate editing and price preview, clarify timed discounts, surface missing prices, and correct pricing documentation. |

---

## 5. Verification Performed in This Audit

* **Documentation coverage** — Reviewed the product requirements, API and database specifications, ADRs, operating and integration documentation, and the existing feature audit.
* **Source code cross-verification** — Traced the Next.js screens and Server Actions through venue-scoped Express APIs, Prisma models, seed data and PostgreSQL constraints. Verified that the effective calendar drives public availability and reservation validation. Venue locks and overlap constraints protect reservations, and configuration writes use revision checks and venue authorization. See [`ADR-014`](../adrs/ADR-014-admin-calendar-consistency.md) and [`ADR-017`](../adrs/ADR-017-admin-workflows.md).
* **Commands executed (pre-change baseline)**
  * `npm --prefix server run test:pure` — **275 passed** across backend unit and integration tests.
  * `npm --prefix server run test:database` — **55 passed** against the verified restricted PostgreSQL scratch schema.
  * `npm run test:web` — **131 passed**, for **461 passing automated checks** across the three suites.
  * `npm run lint` — **Passed** for both packages.
* **Admin dashboard Chromium verification (2026-12-28)** — **10 targeted workflows passed** across the initial run and a clean rerun of the operations workflow. Coverage included the role matrix, customer lookup, admin account management, court editing, exceptions, walk-ins, block creation and release, pricing and coupons, overview, notification settings and responsive dashboard checks. Tests used the existing local frontend build and isolated synthetic data. Live provider delivery and production data were outside the verification scope. See [database operations](../operations/03-DATABASE-OPERATIONS.md) and [browser test setup](../../web/README.md).
* **Supplemental browser and pricing verification** — Reproduced empty court sections for court-specific and venue-wide closures, verified the modified-hours grid, and reproduced the accepted 15-minute override with zero 30-minute slots. Verified the two scratch base rates and zero pricing rules, per-slot pricing without duration proration, and the failure of venue availability for a date when one active court lacks a base rate.
* **Verification limitation** — An initial supplemental assertion expected 60-minute slots after the fixture switched to 30 minutes. The check was corrected and the venue-wide case was verified separately. An interrupted retry left one synthetic closure and logged one schedule-list HTTP 500. The test closure was removed, a direct repository read succeeded, and the original operations workflow passed on a clean rerun. The cause of the one-off 500 remains unverified.

---

## 6. Mandatory Post-Implementation Finalization Phases

> **Mandatory Execution Sequencing**
>
> These phases apply to approved implementation work in Section 3. Capture baseline screenshots before implementation and run routine regression tests as each change is made. Finalize the approved changes using the two phases below. Deferred items remain in Section 4.

### 6.1 Phase 1: Codebase Cleanup and Database Verification

* **Codebase cleanup** — Remove the retired Court Block workflow and Maintenance status across their dependent code, tests, seed data, schema and documentation. Use the approved development scope directly. Backward compatibility, legacy support, unnecessary fallbacks and migrations that preserve retired behavior are out of scope.
* **Database verification** — Validate the resulting schema, seed and relevant constraints using synthetic records in the approved restricted scratch schema. See [`03-DATABASE-OPERATIONS.md`](../operations/03-DATABASE-OPERATIONS.md).

### 6.2 Phase 2: Comprehensive End-to-End Testing

* **Functional verification** — Verify the revised workflows across frontend, API, backend and database, including venue permissions, validation and recovery, representative responsive layouts and protected booking commitments. Record the test results and any remaining limitations separately from the pre-change baseline in Section 5.
* **Required before-and-after screenshots** — Pair each baseline screenshot with a matching post-change screenshot. Use comparable synthetic data, dates, roles, viewport sizes and interaction states. Record the route, role, viewport and scenario. Include representative desktop and mobile layouts for affected responsive screens, mask personal data, and attach the pairs to the implementation review alongside the functional test results.
* **Screenshot coverage** — Capture toast confirmations and inline validation, the customer directory and Staff lookup, venue and court closures, modified hours and a timed exception, the two-status court editor, removal of Court Block entry points, and base rates, adjustments and effective-price preview. Verify that the schedule and booking screens preserve the existing structure and design.
