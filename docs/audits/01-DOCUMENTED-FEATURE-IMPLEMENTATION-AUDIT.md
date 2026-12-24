# Documented Feature Implementation Audit and End-User Gap Analysis — Pickleball Platform

> **Scope:** This audit tracks outstanding, incomplete and deferred work across the Pickleball platform. Each entry links to its source documentation.

---

## 1. Summary Inventory Counts

| Classification | Count | Scope Notes |
|---|---:|---|
| **Deferred feature work** | **8** | Section 3, grouped into items 18–25 in Section 4 |
| **Missing feature** | **1** | Gallery page, item 26 in Section 4 |
| **Other deferred work, planned follow-up and external setup** | **17** | Items 1–17 in Section 4 |
| **Total outstanding items** | **26** | Each row in Section 4 counts once |

---

## 2. Scope and Tracking

Section 3 retains the original gap identifiers for cross-references. Each feature gap lists its remaining work, dependencies and priority.

Before public launch, verify live provider delivery and payments (items 1–3), production readiness (item 17) and static testimonials (item 20).

---

## 3. Feature Implementation Register

The ten gaps below map to nine inventory items. Item 19 groups the booking presentation changes in Gaps 6.3 and 6.4.

### 3.3 Venue, Courts, and Scheduling

#### Gap 3.3: Admin Venue Settings API and UI (`PATCH /venues/:id` — Rollover, Advance Window, Tax Rate, Contact Info) — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§3.3, §4.2), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#7-admin-dashboard--operational-screens) (§7 *Settings*), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain A `venues`).
* **Documented requirement:** Authorized admins (`manage_venues` — `super_admin`) can update venue-level operational settings including `rollover_time`, `advance_booking_days`, `tax_rate`, and facility contact information via REST API (`PATCH /venues/:id`) and `/admin/settings`.
* **Current implementation status:** **Partially implemented**. The venue configuration fields in `/admin/settings` and the venue update endpoint are missing.
* **Existing implementation:** [`venues.routes.js`](../../server/src/modules/venues/venues.routes.js) lacks a `PATCH` route. The tax rate comes from `BOOKING_TAX_RATE` in [`env.js`](../../server/src/config/env.js), so per-venue tax changes require a persistence decision.
* **Remaining gap:** Add `PATCH /venues/:id` and a venue configuration form on `/admin/settings`. Invalidate the `venue:<slug>` cache tag after edits. Decide whether to store tax rates per venue.
* **Dependencies / relevant areas:** `server/src/modules/venues/`, [`schema.prisma`](../../server/prisma/schema.prisma), [`SettingsView.js`](../../web/src/components/features/admin/SettingsView.js).
* **Priority / severity:** **Medium** — Operators need database edits for venue fields and an environment change for tax configuration.

---

### 3.6 Customer Booking, Checkout, and Dashboard UI

#### Gap 6.1: Checkout Wallet Credit Toggle — Deferred
* **Source documentation references:** [`02-BUSINESS-LOGIC.md`](../product/02-BUSINESS-LOGIC.md) (§5.2 Step 4), [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.2 Section 5) and [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md) (§2.4).
* **Documented requirement:** When an authenticated customer has `wallet_balance > 0`, offer a **wallet credit toggle** in the booking summary and checkout confirmation step. Pass the customer’s choice as `use_wallet_credits`.
* **Current implementation status:** **Deferred**. Checkout applies wallet credits automatically without a toggle.
* **Existing implementation:** [`BookingClient.js`](../../web/src/components/features/booking/BookingClient.js#L333-L335) hardcodes `useWalletCredits: true` for both checkout paths. [`OrderSummary.js`](../../web/src/components/features/booking/OrderSummary.js) and [`AuthFlow.js`](../../web/src/components/features/booking/AuthFlow.js) lack a switch.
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

#### Gap 6.4: My Bookings Upcoming / Past / Cancelled Grouping — Deferred
* **Source documentation references:** [`03-UI-UX-SPECIFICATION.md`](../product/03-UI-UX-SPECIFICATION.md#31-my-bookings) (§3.1 *My Bookings*).
* **Documented requirement:** Present the customer’s booking history in separate Upcoming, Past and Cancelled groups.
* **Current implementation status:** **Deferred**. The history view lacks separate groups.
* **Existing implementation:** [`BookingsView`](../../web/src/components/features/dashboard/DashboardViews.js) lacks grouping in both the table and mobile cards.
* **Deferred work:** Group bookings by session timing and cancellation status in both layouts.
* **Dependencies / relevant areas:** [`DashboardViews.js`](../../web/src/components/features/dashboard/DashboardViews.js), [`dashboard/bookings/page.js`](../../web/src/app/(dashboard)/dashboard/bookings/page.js).
* **Priority / severity:** **Low** — Presentation enhancement for browsing booking history.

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

### 3.9 Media Storage and Gallery

#### Gap 9.1: Cloudflare R2 Object Storage and Upload APIs for Court Cover Images — Deferred
* **Source documentation references:** [`01-PROJECT-OVERVIEW.md`](../product/01-PROJECT-OVERVIEW.md) (§3 Stack, §4.4 Integration Points), [`04-FUTURE-WORK.md`](../product/04-FUTURE-WORK.md), [`02-SETUP-GUIDE.md`](../operations/02-SETUP-GUIDE.md), [`01-DATABASE-SCHEMA.md`](../specs/01-DATABASE-SCHEMA.md) (Domain A `courts.cover_image_url`).
* **Documented requirement:** Cloudflare R2 integration (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_ENDPOINT`) for storing and serving court cover images (`courts.cover_image_url`). Review photo uploads are deferred under item 10.
* **Current implementation status:** **Missing**. Storage integration and dynamic court uploads are deferred.
* **Existing implementation:** [`env.js`](../../server/src/config/env.js) lacks validation for `R2_*` variables. The server lacks an R2 client and upload routes.
* **Remaining gap:** Configure R2 credentials and storage, add presigned URL or upload APIs and allow operators to replace court cover images in `/admin/courts`.
* **Dependencies / relevant areas:** [`env.js`](../../server/src/config/env.js), `server/src/modules/venues/`, [`CourtsManager.js`](../../web/src/components/features/admin/CourtsManager.js).
* **Priority / severity:** **Low–Medium** — Operators cannot replace static court images through the admin UI.

---

#### Gap 9.2: Gallery Page for Photos and Videos — Missing / Not Implemented
* **Source documentation references:** Gallery page requirement. See the [frontend architecture](../../web/README.md#2-architecture) and [responsive design guidelines](../product/03-UI-UX-SPECIFICATION.md#4-responsive-behaviour) for the applicable conventions.
* **Documented requirement:** Provide a dedicated public Gallery page where visitors can browse photos and videos, open individual images for a larger view and play videos with playback controls.
* **Current implementation status:** **Missing / Not Implemented**. The public pages lack a dedicated gallery.
* **Remaining gap (initial implementation):** Serve photos and videos directly from the frontend’s `web/public/` folder. Use the existing public page layout and shared UI components. Make browsing, image viewing and video playback work on mobile and desktop following the application’s mobile-first design patterns.
* **Future consideration:** The gallery could later fetch and serve media from cloud object storage such as Cloudflare R2. Cloud storage and its dependencies are outside the initial scope.
* **Dependencies / relevant areas:** [Public page routes](../../web/src/app/(marketing)/), [shared layout](../../web/src/app/(marketing)/layout.js), [local media assets](../../web/public/).
* **Priority / severity:** **Unassigned**.

---

## 4. Outstanding Work, Planned Follow-Up, and External Setup

These **26** items cover missing features, deferred work, planned follow-up and pending external setup. Items 18–26 reference the detailed gaps in Section 3.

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
| 19 | **Booking UI** | Collapsible per-unit summary, additional date picker, court toggle cards and separate booking-history grouping | Deferred (Gaps 6.3 and 6.4) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md) §§2.2–2.4, 3.1 | Add the collapsible unit breakdown, decide on the calendar trigger and court cards, and group bookings by Upcoming, Past and Cancelled. |
| 20 | **Reviews** | Database-backed landing page reviews | Deferred (Gap 7.1) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md#21-landing-page) §2.1 | Verify static testimonials before public launch. Add a public review read and display published reviews with empty and error states. |
| 21 | **Reviews** | Admin review moderation UI | Deferred (Gap 7.2) | [API specification](../specs/02-API-SPECIFICATION.md) §9 | Add an admin view and actions for listing, publishing and suppressing reviews. |
| 22 | **Notifications** | Additional immediate booking, cancellation and refund notices | Deferred (Gap 8.1) | [Business logic](../product/02-BUSINESS-LOGIC.md) §8, [WhatsApp integration](../integrations/01-WHATSAPP-INTEGRATION.md) §4.1 | Add outbox types, handlers and templates for booking confirmation, cancellation, late-capture refunds and cancellation-related credits. |
| 23 | **Media** | R2 integration and dynamic court image uploads | Deferred (Gap 9.1) | [Product overview](../product/01-PROJECT-OVERVIEW.md) §2, [database schema](../specs/01-DATABASE-SCHEMA.md) `courts` | Configure R2 and add court image replacement. Review photo uploads are tracked in item 10. |
| 24 | **Booking UI** | Customer choice to apply wallet credits at checkout | Deferred (Gap 6.1) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md) §§2.2–2.4, [Business logic](../product/02-BUSINESS-LOGIC.md) §§5.2, 7.2 | Allow customers to opt out of applying wallet credits. |
| 25 | **Booking UI** | Independent booking-time confirmation and waiver-policy acknowledgement controls | Deferred (Gap 6.2) | [UI/UX specification](../product/03-UI-UX-SPECIFICATION.md) §2.4, [Business logic](../product/02-BUSINESS-LOGIC.md) §§5.2, 6.3 | Require separate booking-time and policy acknowledgements with the full session time in the confirmation text. |
| 26 | **Media** | Gallery page for photos and videos | Missing / Not Implemented (Gap 9.2) | [Gap 9.2](#gap-92-gallery-page-for-photos-and-videos--missing--not-implemented) | Add a responsive gallery for browsing photos and playing videos served from `web/public/`. |
