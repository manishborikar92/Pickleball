# Pickleball Platform — UI/UX Specification

This document covers all screens, user flows, and design conventions for the customer-facing frontend. Admin dashboard UI is addressed separately in its own section.

---

## 1. Design System

### 1.1 Visual Language

The platform uses a **dark sports aesthetic**: near-black backgrounds with a sharp yellow-green accent. All screens shown in the designs follow this palette consistently.

| Token | Value | Usage |
|---|---|---|
| Background (primary) | `#0D0D0D` / `#111111` | Page and card backgrounds |
| Background (surface) | `#1A1A1A` / `#1E2020` | Cards, modals, input fields |
| Accent (brand) | `#CBFF00` (yellow-green) | CTAs, selected states, highlights, labels |
| Text (primary) | `#FFFFFF` | Headings, body |
| Text (secondary) | `#888888` / `#AAAAAA` | Subtext, placeholders, metadata |
| Text (disabled) | `#555555` | Booked/unavailable slots |
| Destructive | `#FF4444` | Errors |
| Border | `rgba(255,255,255,0.08)` | Card and input borders |

### 1.2 Typography

- **Headings:** Bold, large. Landing page hero uses a very large weight.
- **Body:** Regular weight, 14–16px.
- **Labels:** Uppercase, small, letter-spaced (e.g., "FULL NAME", "PREMIUM COURT").
- Font family: Yet to be decided (current designs suggest a geometric sans-serif).

### 1.3 Components

- **Primary CTA:** Full-width pill button, `#CBFF00` background, black text, uppercase label with an icon (arrow or play). Example: "CONFIRM & PAY", "SEND OTP →", "▶ SUBMIT REVIEW".
- **Slot Chip:** Rounded rectangle showing start and end time. States: Available (dark surface, white text), Selected (accent yellow-green background, black text), Booked/Unavailable (dark, strikethrough text, disabled).
- **Bottom Sheet Modal:** Slides up over a blurred/dimmed background. Used for all auth steps and confirmations. Has a drag handle pill at the top.
- **Input Field:** Dark background, subtle border, left-aligned icon, placeholder text in secondary color.
- **Star Rating:** Tap-to-select, filled stars in accent yellow-green, empty star in outline.
- **Badge/Tag:** Small pill with label. Examples: "INDOOR", "PREMIUM COURT", "LIVE NOW" (with pulsing dot).

---

## 2. Customer-Facing Pages

### 2.1 Landing Page

**Purpose:** Marketing and trust-building. Drives users to book.

**Sections (top to bottom):**

1. **Hero** — Full-bleed dark court background image. "LIVE NOW" badge (pulsing green dot). Large headline: "The Future of Pickleball." Subheadline describing the value proposition. Single primary CTA: "Book Court".

2. **Elite Facility Standards** — Three feature pillars: Pro Surface, Climate Control, Pro Shop. Each has an icon and a two-line description.

3. **Our Facilities** — "Twin Premium Courts" card with a court image. Tags: "Indoor", "Premium". Feature list (Singles/Doubles, Accessible, Climate Controlled). "Indoor Premium" label.

4. **Seamless Experience** — Three-step process numbered 1–2–3: Book → Pay → Play. Each step has a short descriptor.

5. **Player Reviews** — Existing static star-rating and quoted review cards. Verify testimonials before public launch. Database-backed publication of reviews with `is_published = true` is deferred together with the moderation UI.

6. **Find Us** — Map embed or static map image. Address, hours, contact details.

7. **Common Questions (FAQ)** — Accordion-style: bring equipment, advance booking window, cancellation policy.

8. **Footer** — Logo, tagline, Privacy Policy, Terms, social links (Instagram, Facebook).

---

### 2.2 Booking / Checkout Page

**Route:** `/venues/[slug]/book`

**Purpose:** The primary booking interface. Users select a date, one or both courts, one or more consecutive time slots, review the live price, and initiate the auth + payment flow.

**Layout (single scrollable page, no bottom navigation bar):**

**Section 1 — Venue Hero**
- Full-width court image.
- Venue name in large bold text, location address with pin icon.

**Section 2 — Select Date**
- Horizontal scrollable date strip. Selected date highlighted in accent colour.
- Additional calendar popup trigger for dates further out — deferred; retain the existing date strip.
- Only dates within the advance booking window are interactive.

**Section 3 — Select Courts**
- Existing court selection controls; dedicated court toggle cards are deferred.
- Default: no court selected. User must select at least one.
- Each card shows: court name, environment (Indoor), and a brief tag.
- Selecting/deselecting a court immediately refreshes the slot grid below and triggers a `price-preview` API call to update the total.

**Section 4 — Select Time Slots**
- Each active court has a section with its own responsive grid. A venue-wide closure shows **Venue closed on this date** beneath the usable date strip.
- A court-specific closure shows **Closed** in that court's section. **Modified hours** shows the effective local opening and closing times. **Unavailable** explains when the court has no usable schedule or the window is too short for a complete slot.
- Slots are displayed as chips in 12-hour format with AM/PM (e.g. `7:00 AM`, `9:30 AM`, `12:00 PM`, `1:00 PM`).
- **Multi-select rule:** The user can tap any available slot to start a selection. Tapping another slot on the same court extends the range up to it, auto-filling the slots in between (e.g. 7:00 AM selected, tap 11:00 AM → 7:00 AM–12:00 PM); the extension is refused with an inline notice if any slot in the span is unavailable or the session would exceed 12 slots. All selected courts share one time range: tapping a slot inside the range on another court adds that court with the same range (refused with a notice if the court isn't free for the whole range), and range changes apply to every selected court — an asymmetric selection cannot be created.
- Booked, pending, and blocked slots are disabled. A slot affected by a timed Date Exception is labeled **Blocked**.
- When both courts are selected, the slot grids must show the **intersection of available slots** highlighted — slots that are available on at least one court show normally, but the price-preview reflects both courts' pricing.
- Selected slots are highlighted in accent colour. The range is visualised as a connected bar across the selected chips.
- Deselecting a slot in the middle of a range clears the entire selection (no gaps allowed).

**Section 5 — Live Summary**
- Updates in real-time as courts and slots are selected/deselected.
- Shows: "Court 1 + Court 2 · Sunday 11 May · 9:00 AM – 12:00 PM (3 hrs)"
- Price summary: subtotal + tax (rendered conditionally only when tax > 0) + total. A collapsible per-unit breakdown is deferred.
- Price data comes from the `/bookings/price-preview` endpoint, triggered on every selection change (debounced 300ms).
- Promo code input with Apply and Remove controls. Applying a coupon re-calls price preview with `coupon_code`. Positive savings are provisional for guests. Invalid and exhausted codes have distinct error messages, and removing the code refreshes the price. The receipt shows the promo discount and indicates when a fully discounted online booking required no payment.
- Wallet credit toggle (if user is authenticated and has a balance; deferred, Gap 6.1).

**Sticky Bottom CTA**
- "Confirm & Pay" pill button — disabled until at least one court and one slot are selected.
- "🔒 Secure checkout" micro-label beneath.
- Tapping triggers the auth gate (if not verified), then opens the confirm step instantly. Nothing is reserved yet — the hold API call runs only at the final Confirm & Pay click (commit-on-confirm), so abandoning the review leaves no stale hold.

---

### 2.3 Auth Gate — Modal Surface (Booking Context)

The auth gate appears as a bottom-sheet modal overlay on the booking page. It is used exclusively when the user is in an active booking flow — preserving their court and slot selection in React state without any page navigation.

**When the modal is used:**
- User clicks "Confirm & Pay" on `/venues/[slug]/book` while unauthenticated.
- User's JWT expires mid-session while reviewing the checkout summary.
- Any in-context flow where leaving the current page would destroy the selection state.

**When the dedicated `/login` page is used instead:**
- User navigates directly to `/login` with no booking in progress.
- Route guard redirects from a protected page (e.g., `/dashboard/bookings`, `/dashboard/wallet`).
- Shared or external links to the platform.
- Authentication recovery (expired session, device change).

**The booking page never navigates away during auth.** The modal is always used in a booking context. This guarantees the user's court and time slot selection, accumulated in React state, is never lost.

Both the checkout gate and `/login` use the server-side auth actions and cookie session contract described in Section 2A. They do not keep bearer tokens in browser storage.

**Path determination on "Confirm & Pay" click:**

```
Valid JWT in storage?
├─ YES → GET /users/me
│   ├─ name IS NOT NULL → skip auth gate entirely → proceed to Hold
│   └─ name IS NULL    → show Step 3 sheet only (OTP already verified)
└─ NO / 401 → open Auth Gate from Step 1
```

#### Step 1 — Phone Entry (always first for unauthenticated users)

**Content:**
- Phone icon in circular container at top.
- Heading: "Verify to Book"
- Subheading: "Enter your phone number to receive a 6-digit code."
- Input: flag emoji + "+91" (fixed), 10-digit phone number field.
- CTA: "Send OTP →"

---

#### Step 2 — OTP Entry

**Content:**
- Heading: "Enter Code"
- Subheading: "Sent to +91 XXXXX 43210" (example; only the last 5 national digits are visible).
- 6-box OTP input; auto-focuses first box; numeric keyboard on mobile.
- "Resend Code" control with a visible 30-second countdown. It is disabled during the countdown and in-flight verification or resend. A resend calls `POST /auth/otp/send`, displays success or error feedback, and resets or synchronizes the countdown using the API's cooldown metadata.
- CTA: "Verify OTP"

**On success:**
- Backend returns `next_step`.
- `complete_onboarding` → advance to Step 3 (name collection).
- `resume_booking` → close auth gate; proceed to slot hold.
- Customer OTP creates a customer-scoped session, including for users with admin assignments. Admin sign-in uses email/password as described in Section 6.

---

#### Step 3 — Name Collection (first-time users only)

Shown only when `next_step = "complete_onboarding"`. Does not re-appear for returning users.

**Content:**
- Heading: "Almost there!"
- Subheading: "Tell us your name to finish your booking."
- Input labeled "FULL NAME" with person icon and placeholder.
- CTA: "Continue →"

**On submit:**
- Calls `POST /auth/onboarding { name }`.
- On success: auth gate closes; frontend proceeds to slot hold.

**Interrupted onboarding handling:** If the user had previously verified OTP but never submitted a name (closed mid-flow), the frontend detects `user.name = null` on `GET /users/me` and shows only this Step 3 sheet — Steps 1 and 2 are skipped since the JWT is still valid.

---

#### Already Authenticated (No Gate Shown)

If `GET /users/me` returns a user with `name IS NOT NULL` and the JWT is valid, the entire auth gate is bypassed silently. The user proceeds directly to the slot hold. This is the experience for all returning users who have previously completed a booking.

---

### 2.4 Checkout — Waiver & Payment (Commit-on-Confirm)

**Trigger:** Auth gate completed (or skipped for returning users). The confirm step opens instantly from the live price preview — nothing is reserved while the user reviews.

**Content:**
- Full order summary rendered clearly: court(s), date, session time in full unambiguous format (e.g., "Sunday, 11 May 2025 · 9:00 AM to 12:00 PM · 3 hours").
- Coupon field. The wallet credit toggle (Gap 6.1) and collapsible per-unit price breakdown (Gap 6.3) are deferred.
- One mandatory combined acknowledgement enables "Confirm & Pay" after acceptance. Separate mandatory checkboxes (Gap 6.2) are deferred, with the intended copy:
  1. "I confirm my booking is for [full time string] and understand it is non-refundable."
  2. "I accept the Terms & Conditions and Liability Waiver."
- Final total amount.
- CTA: "Confirm & Pay" → commits the booking in one server pass (`POST /bookings/hold` → waiver → initiate-payment), then opens the Razorpay payment sheet or confirms a wallet-only booking. Slot contention at commit shows a clear conflict message and refreshes the grid.
- From the commit, a countdown timer shows the remaining 10-minute payment window. If the gateway step is cancelled or abandoned (popup dismissed, modal closed, reload), the payment can be resumed within the window — a "Resume checkout" banner on the grid shows the remaining time, and the backend reuses the initiated payment order. An expired window releases the slots and returns the user to selection.
- While the order is pending, the button reads "Preparing your payment…" and the countdown continues. Razorpay opens automatically when the order is ready. After 20 seconds, Retry checks the same payment again. Closing checkout or reaching the hold deadline stops the automatic checks.

---

### 2.5 Booking Confirmation Screen

**Trigger:** Successful payment webhook received.

**Content:**
- Success animation or checkmark.
- "You're booked!" heading.
- Booking details card: venue, court, date, time, amount paid.
- Court access PIN for a confirmed online booking. Smart-lock support is a future feature.
- "View My Bookings" and "Book Again" links.
- The web receipt displays on confirmation. Immediate WhatsApp confirmation remains planned. Eligible reminder and review notifications are scheduled separately.

---

### 2.7 Dedicated Login Page — `/login`

**Purpose:** Full-page authentication entry point for all flows outside an active booking. Supports direct navigation, route guard redirects, and shared links.

**URL:** `/login?next=[encoded-path]`

The `next` query param carries the destination the user should be sent to after successful auth. It is validated by the shared `safeNext()` open-redirect guard; if absent or unsafe, it defaults to `/dashboard/overview`.

**Layout:**
- Platform logo and "Welcome back" heading at the top.
- Minimal background — dark theme consistent with design system.
- The same step flow as the modal (Phone → OTP → Name if new user), but rendered as a centred card on desktop and a full-screen view on mobile.

**Step 1 — Phone Entry:**
- Same `PhoneInput` component as the modal.
- Heading: "Sign in to continue" (or "Create your account" for new users — determined after OTP verify).
- Subheading: "Enter your phone number to receive a 6-digit code."
- CTA: "Send OTP →"

**Step 2 — OTP Entry:**
- Same `OtpInput` component as the modal.
- 30-second resend countdown.
- CTA: "Verify OTP"
- On success: `next_step` drives routing (see below).

**Post-verify routing from `/login`:**

| `next_step` | Action |
|---|---|
| `complete_onboarding` | Redirect to `/onboarding?next=[original next]` |
| `resume_booking` | Redirect to `next` (or `/dashboard/overview` if absent) |

**Route guards on `/login`:**
- If already authenticated (`name IS NOT NULL`): redirect to `next` (or `/dashboard/overview`) immediately.
- If authenticated but onboarding incomplete (`name IS NULL`): redirect to `/onboarding?next=...`.

---

### 2.8 Dedicated Onboarding Page — `/onboarding`

**Purpose:** Full-page name collection for first-time users arriving from `/login` or from a route guard redirect. Never shown during an active booking flow (the modal handles that case).

**URL:** `/onboarding?next=[encoded-path]`

**Access rules:**
- Requires a valid JWT. If no JWT → redirect to `/login?next=[same next]` (the destination passes through unchanged).
- If `name IS NOT NULL` (already onboarded) → redirect to `next` or `/dashboard/overview`.

**Layout:**
- Heading: "What should we call you?"
- Subheading: "Your name helps us personalise your booking experience."
- Full-name input (same `NameInput` component as the modal).
- CTA: "Continue →"

**On submit:**
- Calls `POST /auth/onboarding { name }`.
- On success: redirect to `next` or `/dashboard/overview`.
- Error states shown inline.

---

### 2.9 Route Guard Reference

Protected routes are guarded in two layers: an optimistic edge pass in the proxy (`web/src/proxy.js`) and authoritative server-side session checks at the data boundary (`web/src/lib/dal/session.js`). Both layers must agree. Post-auth destinations always travel in the `next` query param, validated by the shared `safeNext()` open-redirect guard.

| Route | Accessible to | Redirect if not met |
|---|---|---|
| `/login` | Unauthenticated only | `next` (or `/dashboard/overview`) if already authenticated |
| `/onboarding` | JWT only (name may be null) | `/login?next=[target]` if no JWT |
| `/venues/[slug]/book` | Public (auth triggered mid-flow via modal) | — |
| `/dashboard/bookings`, `/dashboard/wallet`, `/dashboard/rewards` | JWT + onboarding complete | `/login?next=[current path]` |
| `/review/[id]` | JWT + booking owner | In-page sign-in gate linking to `/login?next=[current path]` |
| `/admin/*` | Eligible admin-password session + authorized venue permissions | `/admin/login?next=[current path]` |
| `/admin/login` | Unauthenticated (or non-admin JWT) | `next` (or `/admin/overview`) if already authenticated as an admin |

**The optimistic proxy (`web/src/proxy.js`) handles:**

- No JWT present on `/dashboard/*` or `/admin/*` → redirect to `/login` / `/admin/login` carrying `?next=[current path]`.
- Expired access token with a valid refresh token → proactive refresh, forwarding fresh cookies to the render.
- Authenticated users landing on `/login` / `/onboarding` → bounced to `next` (or the dashboard overview).
- Admin JWT on customer routes → allowed (admins can browse the customer experience).

**Authoritative server-side checks (`verifySession()` / `requireUser()` / `requireRouteAccess()`) handle:**
- No verified session on a protected page → redirect to `/login?next=[pathname]`.
- Customer session without a name → redirect to `/onboarding?next=[pathname]`.
- Fail-closed route→permission mapping; denial redirects to the area overview.
- Deep-linked pages (`/booking/[id]`, `/review/[id]`) render in-page sign-in gates whose login links carry `?next=` instead of redirecting.
- `force_password_change` flag on an admin password session → redirect to `/admin/change-password`.

---

### 2.10 Rate Your Experience Screen

**Trigger:** Automatically triggered via WhatsApp link after the booking slot end time has passed.

**Route:** `/review/[booking_id]`

**Content (top to bottom):**

1. **Hero** — Full-bleed dark court image (same as on landing).
2. **Header** — "Thank you for playing!" heading. Session context sourced from the booking record — court name(s), venue brand, and the session date/time (e.g., "Court 1, Court 2 — Baseline Arena · Sunday, 13 Jul · 09:00 – 10:00"). Never hardcoded copy.
3. **Rating Card** — Dark card with "How was your experience?" heading. "Tap a star to rate your session." subtext. Five-star tap-to-rate row (filled stars in accent yellow-green) with a rating label (Poor → Excellent). Keyboard: arrow keys move the selection (radiogroup semantics).
4. **Share Your Thoughts** — "Share your thoughts" section label. Multi-line text input with placeholder: "How was the court surface? Did you have a good game?" Labeled "Optional" in bottom-right corner; shows remaining characters near the 1000-char cap.
5. **Add a Photo** *(deferred)* — Dashed-border upload area with camera icon; ships with the Cloudflare R2 integration.
6. **CTA** — "Submit Review" full-width accent button, disabled until a star rating is selected.

**Behaviour:**
- The page resolves its state server-side before rendering, so the form only appears when it can actually be submitted:
  - **Unauthenticated** → sign-in gate ("Sign In to Rate Your Session") whose login CTA carries `?next=/review/[id]`; the user returns to this exact page after verifying. Any draft rating/comment is kept on-device and restored.
  - **Authenticated but not onboarded** → redirect to `/onboarding?next=/review/[id]`.
  - **Booking not found / not owned** → not-found / access-denied card (existence is never leaked).
  - **Booking not yet completed** → "This session hasn't been played yet" card with a link to the booking.
  - **Booking cancelled or expired** → "This booking can't be reviewed" card.
  - **Review already exists** → the submitted state (stars, comment, submission date) — the form is no longer accessible for that booking.
- Star rating is required to enable submit; the comment stays optional.
- Photo upload is deferred until Cloudflare R2 integration lands (`reviews.photo_url` is reserved in the schema).
- After submit, the same submitted state is shown (server-refreshed in the same round trip); duplicate submissions from another tab resolve to it as well.

---

## 2A. Frontend Authentication Architecture

The implemented web application keeps authentication at the server boundary. `web/src/lib/actions/auth.js` owns login and onboarding mutations and writes secure HTTP-only cookies; the dedicated login and checkout gate coordinate requests through the shared `useCustomerOtp()` hook. `web/src/lib/dal/session.js` verifies a cookie session with the backend for server-rendered access decisions, and `web/src/proxy.js` performs only optimistic cookie-presence routing and refreshes an expiring access cookie.

There is no client `AuthProvider`, `AuthContext`, `useAuth`, `useOnboarding`, `useAdminAuth`, or browser `localStorage` token store. The detailed hook-and-client-state proposal in Sections 2A.1–2A.8 below is retained as a historical design record and is not an implementation contract.

### 2A.1 The `useAuth` Hook

A custom React hook that encapsulates the entire customer auth state machine. Both `AuthModal` and the `/login` page import and use this hook — they are simply different shells around the same logic.

```
useAuth({ next, onSuccess, mode })
  mode: 'modal' | 'page'

State machine:
  idle
    → entering_phone   (user starts typing phone)
    → sending_otp      (POST /auth/otp/send in flight)
    → entering_otp     (OTP sent, awaiting user input)
    → verifying_otp    (POST /auth/otp/verify in flight)
    → collecting_name  (nextStep = 'complete_onboarding')
    → submitting_name  (POST /auth/onboarding in flight)
    → authenticated    (terminal — onSuccess() called)
    → error            (any failed step — user can retry)

Exposed values:
  step, phone, isLoading, error, canResendOtp, resendCountdown

Exposed actions:
  setPhone(value)
  sendOtp()
  setOtp(value)
  verifyOtp()
  resendOtp()
  setName(value)
  submitName()
  reset()          ← returns to idle (used when modal is dismissed)
```

### 2A.2 Shared Step Components

These components are UI-only — they receive state and actions as props and render nothing stateful themselves.

| Component | Used on step | Props |
|---|---|---|
| `PhoneStep` | `entering_phone`, `sending_otp` | `phone`, `setPhone`, `onSubmit`, `isLoading`, `error` |
| `OtpStep` | `entering_otp`, `verifying_otp` | `phone`, `onSubmit`, `onResend`, `isLoading`, `error`, `countdown` |
| `NameStep` | `collecting_name`, `submitting_name` | `onSubmit`, `isLoading`, `error` |

### 2A.3 Modal Shell vs Page Shell

The same step components are wrapped in different layout containers:

```
AuthModal (bottom-sheet, for booking context):
  <BottomSheet isOpen={isOpen} onClose={handleDismiss}>
    <PhoneStep  />  or  <OtpStep  />  or  <NameStep  />
    (chosen based on auth.step)
  </BottomSheet>

  Dismissal: user taps outside or swipes down → auth.reset()
  Booking context is fully preserved (no navigation)

LoginPage (/login, for all other contexts):
  <PageLayout>
    <PhoneStep  />  or  <OtpStep  />  or  <NameStep  />
  </PageLayout>

  No dismiss — user uses browser back button
  next from query param drives post-auth redirect (validated by safeNext)
```

### 2A.4 Post-Auth Routing Logic

`onSuccess` is called by `useAuth` when the state machine reaches `authenticated`. The behaviour differs between modal and page mode:

```
Modal mode (onSuccess):
  nextStep === 'complete_onboarding' → transition modal to NameStep
  nextStep === 'resume_booking'      → close modal → proceed to booking hold

Page mode (onSuccess):
  nextStep === 'complete_onboarding' → router.push('/onboarding?next=...')
  nextStep === 'resume_booking'      → router.push(next || '/dashboard/overview')
```

### 2A.5 The `useOnboarding` Hook

A narrower hook used only on the `/onboarding` page (and by the `NameStep` component inside the auth flow). Encapsulates name collection only:

```
useOnboarding({ next, onSuccess })
  State: name, isLoading, error
  Actions: setName(value), submit()
```

The `NameStep` component in the auth flow is powered by this hook through `useAuth`'s internal delegation.

### 2A.6 Session Restoration on App Load

> **Implemented behavior.** Browser credentials are secure HTTP-only cookies. The proxy attempts a refresh before render when necessary; server pages and DAL functions call `verifySession()` to authenticate against the backend. A missing, invalid, or unrefreshable cookie session is treated as unauthenticated. No client-side token decoding, token clearing, or global client auth state is used.

On every app load or page navigation, a top-level `AuthProvider` component (wrapping the Next.js layout) checks session state:

```
1. Read JWT from localStorage (customer) or secure cookie (admin — TBD).
2. If JWT exists and not expired (client-side exp check):
   → Call GET /users/me to confirm validity and get current user state.
   → If name IS NULL: user is partially onboarded.
     → On /book: show NameStep modal when they click "Confirm & Pay".
     → On /bookings or /wallet: route guard redirects to /onboarding.
   → If name IS NOT NULL: fully authenticated → store user in AuthContext.
3. If JWT is absent or expired:
   → Clear any stale tokens.
   → User is unauthenticated → route guards apply on page access.
```

### 2A.7 Booking Context Preservation

> **Implemented behavior.** `/venues/[slug]/book` implements the **Hybrid Persistence Architecture** for complete state preservation across page refreshes (F5) and payment gateway redirects:
> 1. **URL Date Parameter (`?date=YYYY-MM-DD`)**: Synchronizes calendar date selection to the browser URL for deep-linking and sharing. Next.js 16 Server Components (`BookPage`) read `searchParams` during SSR to pre-fetch date availability on the first HTTP request with zero client waterfalls.
> 2. **Session Storage Draft Selection (`pb:draft:${venueId}`)**: Persists uncommitted court selections, slot time ranges, and applied coupon codes in `sessionStorage` with schema versioning (`version: 1`), venue isolation, and a 2-hour TTL. Restored selections are intersected with live server availability on mount; if a slot became booked or past, it is deselected gracefully with a user notice.
> 3. **Session Storage Active Payment Hold (`pb:hold:${venueId}`)**: Persists the active 10-minute server slot reservation snapshot and `bookingId`, allowing seamless payment resumption after gateway returns, full-page reloads, or cancelled payment popups.

### 2A.8 Admin Auth Architecture

> **Implemented behavior.** Admin and customer authentication use the same cookie-session transport and server-action/DAL boundaries, with backend role and permission checks deciding access. There is no separate client token store or `useAdminAuth` implementation.

Admin auth (`/admin/login`, activation, reset) uses an entirely separate `useAdminAuth` hook that calls the `/auth/admin/*` endpoints. It does not share state or components with `useAuth`. Admin-side logic does not bleed into the customer auth flow.

---

## 3. User Account

Both dashboards inherit the site palette. The shared navigation stays expanded on desktop with a continuous divider through the header and opens as a modal drawer on smaller screens. Administrative destinations reflect venue permissions and launch configuration. The customer overview links to upcoming and recent reservations, wallet credit and pending rewards. Customers can resume an active hold when their saved checkout matches the server record.

### 3.1 My Bookings

Lists bookings for the authenticated customer in descending reservation date and time order with the existing status filter (`confirmed`, `walk_in`, `completed`, `cancelled`). The responsive table and mobile cards use server-backed pagination with 5 rows by default, page-size options of 5, 10, 20 and 50 (valid API limits are also supported in direct URLs), and the server-provided matching total. Changing or clearing the status filter or changing page size returns to page 1. The URL preserves the selected page, limit and status across navigation, refresh, sign-in and onboarding. Out-of-range pages return to the last available page (page 1 when no bookings match). All is the default. Upcoming shows confirmed and walk-in sessions that have yet to end, earliest first. Past includes completed sessions and elapsed confirmed and walk-in bookings. The venue time zone determines the cutoff. Cancelled shows cancellations only. Switching groups resets status and page, and the URL retains the group.

Each booking card shows: court name, date/time, status badge, booking amount, and a "Rate Session" button for completed bookings without a review. Other bookings offer a "View" button.

If the booking has an associated pending reward instance, an accent badge ("🎁 Scratch Card waiting!") appears on the booking card and tapping it navigates to My Rewards, where the scratch card can be revealed.

### 3.2 Wallet & Credits

Shows the balance separately from paginated transactions. Customers can filter credits issued or redeemed and see the date, reason, signed amount and resulting balance.

### 3.3 Profile

**Route:** `/dashboard/profile`

The Profile page is a separate account-settings destination in the authenticated customer dashboard and is reachable from the shared sidebar navigation. It uses the standard dashboard shell, left-aligned section header, responsive card layout, shared form controls, and a scrollable content region on shorter desktop viewports.

The editable field is the customer's normalized full name. The form provides explicit labeling, shared Zod validation, a disabled submit state while `PATCH /users/me` is in flight, inline validation feedback, server-error feedback, and a shared toast on success. The canonical response updates the visible name and refreshes the dashboard session so the sidebar reflects the new value immediately.

The verified sign-in phone number is displayed as read-only account context. Phone-number changes are not part of the current profile API and remain an assisted support workflow. No other profile fields are implied by this page until they are added to the domain model and API contract.

### 3.4 My Rewards

Customers can filter paginated rewards by All, Waiting, Revealed or Expired. Each page groups cards under **Ready to Scratch** and **Past**.

**Pending card (scratch card):** Shows a scratch card graphic with an unscratched surface, the booking it was earned from, and an expiry countdown ("Expires in 5 days"). Tapping opens the reward overlay.

**Past card (revealed):** Shows the scratch card in revealed state with the prize label. A "won" badge in accent green for prizes; a subtle grey tone for `no_prize`.

**Past card (expired):** Greyed out, "Expired" badge. No interaction.

---

### 3.5 Reward Reveal Overlay

**Implemented interaction (authoritative):** Rewards are revealed in the `RewardExperience` overlay, not at a standalone route. On a booking-confirmation page, a pending reward can auto-present after a short delay; if dismissed, a foil teaser card reopens the same overlay. The same experience is available on `/dashboard/rewards`. The overlay is a bottom sheet on mobile and a centered dialog on desktop, with an explicit keyboard/assistive-technology reveal button as well as the cosmetic scratch gesture.

**Overlay states:**

1. The header identifies the reward and earning booking. The user can dismiss the overlay.
2. A pending card displays its configured scratch theme and an accessible reveal control.
3. A scratch gesture or reveal control calls `POST /rewards/instances/:id/reveal`. The returned outcome determines the reveal animation.
4. A `no_prize` outcome displays its label. A `voucher` outcome displays its label, code, terms, validity and redemption state.
5. Expired instances display an expired state and cannot be revealed. Previously revealed instances display their recorded outcome and voucher status.

The scratch animation is cosmetic. The server controls the outcome, voucher issuance and redemption. The same overlay is reused on booking confirmation and My Rewards.

---

## 4. Responsive Behaviour

All customer-facing pages are **mobile-first**. The booking page design shown in the mockups has **no bottom navigation bar** — the layout uses a sticky "Confirm & Pay" CTA at the bottom of the scroll container.

On desktop, the layout switches to a two-column arrangement: date/slot selection on the left, summary + CTA on the right. Auth gate modals become centered dialog boxes instead of bottom sheets.

---

## 5. Real-Time Slot State Sync — Deferred

> **Deferred Implementation.** At low concurrent user volume, the "slot was just taken" error returned when a user tries to lock an already-held slot is an acceptable experience. Real-time sync is added when concurrent booking contention becomes a noticeable problem.

**When implemented:** The backend broadcasts a slot-state-change event whenever a booking enters `pending_payment`, `confirmed`, or `expired` state. The frontend subscribes to the current venue/date channel and updates the slot chip state without a page refresh. Implementation options: Socket.io WebSockets or Server-Sent Events.

---

## 6. Admin Panel — Auth Pages

> [!NOTE]
> **Implementation Status: Built**
> The admin login, activation, forgot-password, reset-password, and forced-change screens use the backend lifecycle APIs. Live invitation and reset email require Resend configuration.

The admin panel is a separate authenticated surface at `/admin`. It uses credential-based auth entirely independent of the customer OTP flow.

### 6.1 Admin Login Page — `/admin/login`

**Purpose:** Entry point for all non-customer roles.

**Layout:**
- Platform logo and "Admin Panel" label at the top.
- Email input (type `email`, autofocus).
- Password input (type `password`, with show/hide toggle).
- "Sign In" primary button (full width, accent colour).
- "Forgot your password?" link → navigates to `/admin/forgot-password`.
- No self-registration link — accounts are admin-provisioned only.

**Behaviour:**
- On submit: calls `POST /auth/admin/login`.
- `next_step: "admin_dashboard"` → redirect to `/admin`.
- `next_step: "force_password_change"` → redirect to `/admin/change-password`.
- Error states rendered inline below the form (not as page-level alerts):
  - `INVALID_CREDENTIALS` → "Incorrect email or password."
  - `ACCOUNT_LOCKED` → "Account locked due to too many failed attempts. Try again at [time]."
  - `ACCOUNT_SUSPENDED` → "Your account has been suspended. Contact your administrator."
  - `ACCOUNT_NOT_ACTIVATED` → "Account not yet activated. Check your email for the activation link."

---

### 6.2 Account Activation Page — `/admin/activate`

**Purpose:** Shown when an admin user clicks the activation link in their provisioning email.

**URL shape:** `/admin/activate?token=<raw-token>`

**Layout:**
- "Set your password" heading.
- Password input + confirm password input.
- Password length guidance and inline validation.
- "Activate Account" button.

**Behaviour:**
- On submit: calls `POST /auth/admin/activate { token, password, password_confirm }`.
- On success: show confirmation and a link to admin sign-in.
- `INVALID_ACTIVATION_TOKEN` → "This activation link has expired or is invalid. Ask your administrator to resend the activation email."
- `PASSWORD_TOO_WEAK` → Inline validation shown before submit.

---

### 6.3 Forgot Password Page — `/admin/forgot-password`

**Layout:**
- "Reset your password" heading.
- Email input.
- "Send Reset Link" button.
- Back to login link.

**Behaviour:**
- Calls `POST /auth/admin/forgot-password { email }`.
- Shows a generic acknowledgement for a well-formed request regardless of account existence or email outcome.

---

### 6.4 Password Reset Page — `/admin/reset-password`

**URL shape:** `/admin/reset-password?token=<raw-token>`

**Layout:** Identical to the activation page — new password + confirm password inputs.

**Behaviour:**
- Calls `POST /auth/admin/reset-password { token, password, password_confirm }`.
- On success: show confirmation and a link to admin sign-in with the new password.
- Expired token → friendly error with link to request a new reset.

---

### 6.5 Force Password Change Page — `/admin/change-password`

Shown when `next_step: "force_password_change"` is returned after login. All other admin routes redirect here until the password is changed.

**Layout:**
- "You must change your password to continue" heading.
- Current password input + new password + confirm.
- "Update Password" button.

**Behaviour:**
- Calls `POST /auth/admin/change-password`.
- On success: clears `force_password_change` flag, redirect to `/admin`.

---

## 7. Admin Dashboard — Operational Screens

The admin dashboard is a separate authenticated route group within the Next.js application at `/admin`. Access requires a valid admin password session and the appropriate `venue_user_roles` assignment.

| Screen | Status | Key Functions |
|---|---|---|
| **Overview / Home** | Implemented | Venue-local revenue, utilization, pending holds, active courts, booking count and today's court grid and activity. |
| **Bookings** | Implemented | Filter venue bookings, review and record walk-in cash, and perform eligible facility-initiated cancellation with wallet credit. |
| **Schedule** | Implemented | Manage court hours and daily exceptions, with date and court filters and pagination. |
| **Pricing** | Launch | Base rates, Price adjustments and Coupons in that order. Set ₹ per slot, repair missing or invalid rates and preview the effective price for a court, date and local start time. Manage coupons and adjustments, including recurring timed discounts. Choose Increase or Reduce, amount, unit, court and schedule. More options contains environment and priority. Save normally or as inactive. Requires `edit_pricing` at the venue. |
| **Courts** | Implemented | Edit basic court details and status (active/offline). Retain static cover images; dynamic uploads are deferred. |
| **People** | Built | Venue-associated phone lookup; paginated bookings, wallet ledger and reward instances; manual credit, verified phone change, permission-gated controls. |
| **Admin Account Management** | Built | Venue directory at `/admin/users` with invitations/resend, link revocation, withdrawal/reinvitation, name/email/role editing, suspension/reactivation, unlocking and forced reset. Consequential actions require confirmation. |
| **Notifications** | Built | Activity log for `manage_bookings` and Delivery settings for `manage_venues`. Operator-editable venue configuration (rollover, advance window, tax rate, contact info) is deferred. |
| **Reviews moderation UI** | Deferred | Existing authorized moderation APIs remain available. Dynamic public reviews and a dedicated management screen are future work. |
| **Rewards** | **Built** | Redeem voucher, Issued rewards and Reward configuration. Configure prize pools and active dates with `edit_pricing`. |

The sidebar groups Overview, Bookings, People and Rewards under Operations. Venue management contains Schedule, Courts and Pricing. Administration contains Notifications. The active tab and supported filters survive refresh and ordinary sign-in. Phone searches and verification codes stay in the form.

Bookings opens the booking list. Walk-in booking loads today's slots. Use Date exceptions for a full-day or timed closure. Use Offline in Courts to take a court out of service until reactivation.

Short admin confirmations appear at the viewport edge for six seconds. Hover or keyboard focus pauses dismissal. Use Dismiss confirmation or press Escape while focused on it. Validation, conflict recovery, verification codes, payment results and follow-up instructions stay with the relevant workflow.

In Schedule and Pricing, Add expands below the section heading. Edit expands below the selected template, exception, rule or coupon. Delete rule opens a confirmation dialog showing the adjustment, court and schedule. Delete exception shows its confirmation under the affected date and court. Courts opens the editor below the selected table row or inside the mobile card. Each section allows one open editor. Saving or cancelling collapses it and returns focus to its trigger or the section heading when the record disappears.

Schedule forms show the venue's time zone and rollover time. Operators select a court and weekdays for standard hours. Date Exceptions shows From, Through and Court above the list. The inclusive date range starts at venue-local today by default. All dates clears the range and keeps the court selection. Add exception asks for the date, an explicit court scope, and the change to apply. Times appear when needed. Operators can add an internal note and review the effect before saving. If the revision is stale, they can review the latest values alongside their draft before saving again. The walk-in screen loads live slots and confirms the recorded cash quote. On a contention error it refreshes the slot options and retains applicable form input.

The overview prefers the launch venue when authorized and resolves another active authorized venue when necessary. It displays actual zero values, N/A for utilization without operating capacity, court statuses and slot states with text labels, a loading skeleton, and an error retry.

Eligible customer rows and mobile cards offer Cancel booking. The confirmation dialog shows the affected courts, local session time and calculated wallet credit and requires a reason. Controls are disabled while submitting, and success refreshes the bookings list. Operators are prompted to inform the customer through support after cancellation.

The daily exceptions filter combines date and court selection and preserves both across pagination and refresh. Authorized court operators use an inline editor for name, optional surface type and status. The form displays booking conflicts with the venue-local interval and offers a reload action for stale concurrent edits.
