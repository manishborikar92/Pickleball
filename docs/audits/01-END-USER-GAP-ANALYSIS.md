# End-User Feature Gap Analysis — Pickleball Platform

This report presents a comprehensive, repository-wide audit of all remaining customer-facing feature gaps, missing integrations, and deferred workflows on the Pickleball platform. The findings are strictly limited to features and functionalities that are explicitly documented in the project's Markdown (`.md`) files but have not yet been fully implemented in the codebase.

The customer self-service profile update (`PATCH /users/me`) and its `/dashboard/profile` experience are implemented and therefore intentionally do not appear as an outstanding gap in this report. The current implementation and verification evidence are tracked in [02-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md](02-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md), Item 5.1.

---

## 1. Availability

### Shared Court Selection Slot Intersection Highlighting
* **Current Status:** ✅ Implemented 2026-07-19
* **Documented in:** [03-UI-UX-SPECIFICATION.md](file:///c:/Users/manis/Projects/Pickleball/docs/product/03-UI-UX-SPECIFICATION.md) Section 2.2 ("Section 4 — Select Time Slots")
* **Description:**
  The UI/UX Specification states: "When both courts are selected, the slot grids must show the intersection of available slots highlighted — slots that are available on at least one court show normally."
* **Delivered:**
  * `getSharedAvailableSlotTimes()` in `bookingEngine.js` computes the start times available on every court; `useBookingSelection.js` exposes the set to the grids.
  * `SlotGrid.js` renders shared slots with a subtle accent-border highlight (selected styling always wins). Covered by unit tests in `web/tests/core.test.js`.
* **User Impact:** Medium (Makes it harder for groups to book consecutive slots spanning both courts).
* **Dependencies:** None.

### Prevention of Asymmetric Multi-Court Selections in UI
* **Current Status:** ✅ Implemented 2026-07-19
* **Documented in:** [02-BUSINESS-LOGIC.md](file:///c:/Users/manis/Projects/Pickleball/docs/product/02-BUSINESS-LOGIC.md) Section 5.1 ("Selection Model")
* **Description:** 
  The business logic requires all selected courts to share the exact same start and end times. Previously the grid allowed mismatched per-court selections that only failed reactively at checkout.
* **Delivered:**
  * All click gestures now run through the pure `reduceSlotClick()` reducer in `bookingEngine.js`, which mirrors one shared time range across every selected court: joining a court mirrors the full range (only if the court is free for all of it), extending the range extends it on all selected courts (refused with an inline notice if any selected court is not free), and tapping a distant slot auto-fills the intermediate slots. Session caps (12 slots / 8 courts, matching backend Joi validators) are refused up-front with clear notices.
  * An asymmetric selection is now unrepresentable in the UI; `buildBookingSelectionPayload` symmetry validation remains as the checkout-time safeguard. Covered by unit tests in `web/tests/core.test.js`, including a regression walk asserting every reachable state passes the symmetry check.
* **User Impact:** Medium (Clunky checkout UX).
* **Dependencies:** None.

---

## 2. Booking & Checkout

### 10-Minute Hold Countdown Timer
* **Current Status:** ✅ Implemented 2026-07-19
* **Documented in:** [03-UI-UX-SPECIFICATION.md](file:///c:/Users/manis/Projects/Pickleball/docs/product/03-UI-UX-SPECIFICATION.md) Section 2.4 ("Checkout — Hold Confirmed")
* **Description:** 
  The UI/UX Specification requests a "countdown timer showing remaining hold time (10 minutes)" on the checkout and waiver screen, backed by a hold that is secured *before* the user reviews checkout.
* **Delivered:**
  * Checkout is commit-on-confirm: the confirm modal opens instantly with the live price preview and reserves nothing; `checkoutBookingAction` runs the whole hold → waiver → initiate-payment transaction when the user clicks the final Confirm & Pay button (`lib/services/checkout.js` — `runCheckout`). Abandoning the review step leaves no server-side state, and slot contention at commit surfaces as a clear conflict message with a grid refresh.
  * From the commit, `useCountdown` (new hook) drives a live m:ss countdown of the 10-minute payment window on the waiver card (`AuthFlow.js`), switching to a danger tone for the final minute; an expired window releases local state, refreshes availability, and returns the user to the grid with an explanatory panel. Server-observed expiry (410 `BOOKING_EXPIRED`) follows the same path.
  * Uncommitted draft selections (courts, slot time ranges, applied coupons) persist in `sessionStorage` (`pb:draft:${venueId}`, version: 1, 2-hour TTL) with calendar date synchronized to the URL search parameter (`?date=YYYY-MM-DD`). The committed hold plus a checkout-view snapshot persist under `pb:hold:${venueId}`, so a dismissed payment popup, closed modal, reload, or return from the gateway can all resume the same payment within the TTL (a "Resume checkout" banner shows the remaining time; `confirmHeldBookingAction` reuses the initiated payment order). Hold-limit (429) failures surface as actionable messages.
* **User Impact:** High (Without a timer, users have no idea how much time they have to pay; slot hoarding or locking conflicts are hidden).
* **Dependencies:** None.

### Online Booking PIN Display

Confirmed online bookings have a four-digit PIN. The online confirmation transaction stores it after a verified capture or internal wallet settlement, and the owner sees it in booking details. Smart-lock and door access remain deferred.

### Checkout and Payment Verification

Razorpay opens in a modal. The authenticated Server Action submits the Checkout signature, and the customer sees the result on the booking detail screen. The signed webhook and reconciliation recover missed Checkout callbacks.

### Same-order Payment Retry

Until the hold expires, an eligible retry uses the existing Razorpay order. A failed attempt leaves the order payable and the wallet reservation in place. Dismissing checkout lets the customer resume. The stable receipt and database claim prevent concurrent initialization from creating a second order.

## 3. Notifications

### Scheduled WhatsApp Reminders (T-24h / T-2h)
* **Current Status:** ✅ Implemented — infrastructure built 2026-07-28 (delivery pending Meta activation)
* **Documented in:** [02-BUSINESS-LOGIC.md](file:///c:/Users/manis/Projects/Pickleball/docs/product/02-BUSINESS-LOGIC.md) Section 8 ("Automated Notification Matrix"), [ADR-011](file:///c:/Users/manis/Projects/Pickleball/docs/adrs/ADR-011-notifications-module.md), [01-DATABASE-SCHEMA.md](file:///c:/Users/manis/Projects/Pickleball/docs/specs/01-DATABASE-SCHEMA.md) Domain G
* **Description:**
  The notification matrix defines scheduled WhatsApp reminders to be sent before the player's scheduled play time, **24 hours** and **2 hours** ahead. The complete scheduling infrastructure, business logic, dispatch handlers, transport abstraction, and admin controls are now implemented. Only Meta configuration remains.
* **Delivered:**
  * A PostgreSQL-backed notification outbox driven by the existing in-process scheduler (`dispatch-due-notifications` job) — no BullMQ/pg-boss needed, no Redis (ADR-011). Idempotent, retry-with-backoff, dead-letter, fully audited.
  * The notification planner schedules T-24h and T-2h reminders inside online confirmation and admin walk-in transactions. Phantom or late payment transitions and administrative blocks produce no reminder rows.
  * A **dispatcher** that claims due rows, re-checks booking eligibility at dispatch time, and sends via a WhatsApp transport that runs in **dry-run mode** until Meta is configured.
  * A **notification transport** abstraction (`notifications.transport.js`) that can later support Meta WhatsApp delivery with no change to scheduling/business logic.
  * An admin toggle (`reminders_enabled`) on `/admin/settings`, gated by `manage_venues` (super_admin).
* **Remaining (Meta-only):** Meta credentials, approved `reminder_t24`/`reminder_t2h` utility templates, `NOTIFICATIONS_TRANSPORT_MODE=live`, enable the toggle.
* **User Impact:** Medium.
* **Dependencies:** None (Meta activation).

### Post-Session WhatsApp Review Requests
* **Current Status:** ✅ Implemented — infrastructure built 2026-07-28 (delivery pending Meta activation)
* **Documented in:** [02-BUSINESS-LOGIC.md](file:///c:/Users/manis/Projects/Pickleball/docs/product/02-BUSINESS-LOGIC.md) Section 8 ("Automated Notification Matrix"), [ADR-011](file:///c:/Users/manis/Projects/Pickleball/docs/adrs/ADR-011-notifications-module.md), [01-DATABASE-SCHEMA.md](file:///c:/Users/manis/Projects/Pickleball/docs/specs/01-DATABASE-SCHEMA.md) Domain G
* **Description:**
  After a booking has ended, the system automatically schedules a WhatsApp review request containing a direct review link (`/review/{bookingId}`). The complete scheduling and notification logic is implemented; delivery activates after Meta WhatsApp integration.
* **Delivered:**
  * Admin toggle (`review_requests_enabled`) on `/admin/settings` (`manage_venues`).
  * The planner schedules a `review_request` row targeting the booking's session-end UTC inside the confirm transaction.
  * The dispatcher sends it **only once the booking reaches `completed`** (released back to `scheduled` while the completion sweeper catches up; gives up after a 48h max delay), with the absolute review link `${FRONTEND_BASE_URL}/review/{bookingId}` built into the template parameters.
* **Remaining (Meta-only):** approved `review_request` utility template + the shared Meta activation steps above.
* **User Impact:** Medium (reduces organic user review collection until activated).
* **Dependencies:** Scheduled WhatsApp Reminders infrastructure (shared).

**How the notification features work together end-to-end:**
1. Admin enables the toggles at `/admin/settings` (`manage_venues`, super_admin).
2. When a booking is confirmed (online payment, wallet-only, or admin walk-in), the notification planner runs inside the confirm transaction and inserts the reminder + review-request outbox rows the venue has enabled. A rolled-back confirmation leaves no rows; a duplicate confirm signal is absorbed by `UNIQUE (booking_id, type)`.
3. The existing scheduler's `dispatch-due-notifications` job claims due rows each cycle, re-checks booking eligibility at dispatch time (cancellations/expiry are honored — no message ever goes out for a voided booking), and sends via the transport. Today that transport is **dry-run**: it logs the would-be message and marks the row `sent` with `provider: 'dry_run'`, so the whole pipeline is exercised and observable with zero real delivery.
4. Failed deliveries retry with backoff and dead-letter at `maxAttempts`, all visible in `GET /notifications/log` (`manage_bookings`) and the settings page's recent-activity panel.

**Remaining pending until Meta setup is completed (~30 days out):**
* Meta credentials + WABA/phone-number ID (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`).
* The three approved utility templates (`WHATSAPP_REMINDER_T24_TEMPLATE_NAME`, `WHATSAPP_REMINDER_T2H_TEMPLATE_NAME`, `WHATSAPP_REVIEW_TEMPLATE_NAME`).
* `NOTIFICATIONS_TRANSPORT_MODE=live` (config-build validation enforces the credentials + templates in production).
* Webhook registration + any Meta-specific final settings.

See [ADR-011](file:///c:/Users/manis/Projects/Pickleball/docs/adrs/ADR-011-notifications-module.md) for the architecture decision and [01-WHATSAPP-INTEGRATION.md](file:///c:/Users/manis/Projects/Pickleball/docs/integrations/01-WHATSAPP-INTEGRATION.md) for the template + cost details.

---

## 4. Other User Features

### Reward Engine (Scratch Cards / Voucher Prizes)
* **Current Status:** ✅ Implemented (2026-07-16)
* **Documented in:** [ADR-010](file:///c:/Users/manis/Projects/Pickleball/docs/adrs/ADR-010-rewards-module.md), [01-DATABASE-SCHEMA.md](file:///c:/Users/manis/Projects/Pickleball/docs/specs/01-DATABASE-SCHEMA.md) Domain F, [02-API-SPECIFICATION.md](file:///c:/Users/manis/Projects/Pickleball/docs/specs/02-API-SPECIFICATION.md) Sections 10–11
* **Description:** 
  The Reward Engine is live end-to-end: booking confirmation atomically issues reward instances (weighted server-side draw, outcome hidden until reveal); on arrival at the confirmation page the scratch overlay presents itself automatically (closable via a top-right X), and a dismissed card persists as a tappable foil teaser in the right panel above the map that reopens the overlay. Prizes are external offer vouchers (e.g., the venue's F&B stall) with unique codes and staff-tracked redemption. Prizes never touch wallet credits (product direction — see ADR-010).
* **Delivered Pieces:**
  * Backend `rewards` module: issuance inside the booking-confirmation transaction, reveal + voucher issuance, staff redemption, mechanism management (`edit_pricing`), moderation listing (`manage_bookings`), and the expiry sweeper job.
  * Frontend (customer): `RewardExperience` overlay flow (auto-present once → teaser card fallback → reopen on tap) with the `RewardReveal` scratch surface (painted foil, stroke-based scratching, ~55% auto-clear, confetti on wins, accessible no-gesture reveal) on the booking-confirmation page and `/dashboard/rewards`; voucher display with tap-to-copy; "🎁 Scratch Card waiting!" badge on My Bookings.
  * Frontend (admin): `/admin/rewards` panel — voucher redemption desk, mechanism create/edit with live probability-sum validation, pause/activate, and an issued-rewards table with per-row redeem/expire.
* **Remaining (Deferred):** WhatsApp reward notification.
* **User Impact:** Resolved.
* **Dependencies:** None.

---

# Execution & Release Roadmap

The identified gaps are prioritized into three phases to organize development prior to production release.

```mermaid
graph TD
    %% Phase 1: Production Launch Blockers
    subgraph Phase 1 ["Phase 1 — Critical Before Production"]
        A3["10-Minute Hold Countdown Timer — ✅ DONE"]
    end

    %% Phase 2: High Priority MVP Features
    subgraph Phase 2 ["Phase 2 — High Priority MVP"]
        B1["Slot Intersection Highlighting — ✅ DONE"]
        B2["Asymmetric Court Selection Prevention — ✅ DONE"]
    end

    %% Phase 3: Nice to Have / Post-Launch Enhancements
    subgraph Phase 3 ["Phase 3 — Nice to Have / Post-Launch"]
        C1["Scheduled WhatsApp Reminders (T-24h/T-2h) — ✅ INFRA DONE (Meta pending)"]
        C2["Post-Session Review Requests — ✅ INFRA DONE (Meta pending)"]
        C4["Reward Engine (Scratch Cards) — ✅ DONE"]
        C6["Smart-lock and door access — deferred"]
    end

    A3 --> B2
```

## Phase 1 — Critical Before Production
*Features that prevent a production-ready, secure user experience.*

1. **10-Minute Hold Countdown Timer & Hold Lock Timing** — ✅ Implemented 2026-07-19
   * *Rationale:* Essential to prevent users from attempting checkout on expired/taken slots, and coordinates client-server timing. Delivered as a hold-first checkout with a live countdown, sessionStorage-backed payment resume, and graceful expiry handling.
2. **Same-order payment retry** — preserves the active hold and reopens the same Razorpay order.
3. **Admin account lifecycle** — Implemented and verified locally 2026-12-12. Venue super admins can invite and resend, and admins can activate, reset a password, and complete a required password change.
   * *Remaining:* Deploy the coordinated schema and server change, configure the verified Resend sender, and run the authorized live delivery check. See [ADR-013](../adrs/ADR-013-admin-account-lifecycle.md).

---

## Phase 2 — High Priority
*Important usability or compliance improvements expected in an MVP.*

1. **Shared Court Selection Slot Intersection Highlighting** — ✅ Implemented 2026-07-19
   * *Rationale:* Greatly improves multi-court selection workflow efficiency. Delivered as an accent-border highlight (with legend and accessible labels) on slots open across all courts.
2. **Prevention of Asymmetric Multi-Court Selections in UI** — ✅ Implemented 2026-07-19
   * *Rationale:* Prevents validation alerts on checkout submit by locking inputs earlier. Delivered via the mirrored session-range selection reducer with jump-fill and proactive session caps.
3. **Razorpay Checkout and Payment Verification** — Core flows verified in Test Mode on 2026-12-15. See [Item 7.2](02-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md#item-72-razorpay-payment-gateway) for remaining verification.

---

## Phase 3 — Nice to Have
*Enhancements that improve user engagement, retention, or support multi-venue scaling.*

1. **Scheduled WhatsApp Reminders (T-24h / T-2h)** — ✅ Infrastructure implemented 2026-07-28 (delivery pending Meta)
   * *Rationale:* Enhances attendance rate and preparedness. Delivered as a PostgreSQL outbox + in-process dispatcher with dry-run transport and admin toggles (ADR-011).
2. **Post-Session WhatsApp Review Requests** — ✅ Infrastructure implemented 2026-07-28 (delivery pending Meta)
   * *Rationale:* Automates review gathering. Shares the same outbox + dispatcher; sends only once the booking is `completed`, with the direct `/review/{bookingId}` link (ADR-011).
3. **Reward Engine (Scratch Cards & Voucher Prizes)** — ✅ Implemented 2026-07-16
   * *Rationale:* Promotes engagement via post-booking gamification (scratch cards). Delivered with voucher-only prizes and staff-tracked redemption (ADR-010).
4. **Smart-lock and Door Access Integration** — Deferred. PIN generation and display for confirmed online bookings are implemented.
