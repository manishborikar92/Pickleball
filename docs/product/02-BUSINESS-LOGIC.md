# Pickleball Platform — Business Logic & Workflows

This document defines all business rules, state transitions, edge cases, and operational policies. The backend is the single source of truth for all logic described here. The frontend never computes prices, availability, or booking states independently.

---

## 1. Role-Based Access Control (RBAC)

### 1.1 Permission Model

Routes are guarded by **specific permissions**. The backend uses `requireVenuePermission` with a capability such as `edit_pricing` and the target venue. Roles can be reconfigured and new roles added without touching route-level permission checks.

### 1.2 Roles & Permission Matrix

Four roles are seeded at launch. `super_admin` and `customer` are actively used from day one. `manager` and `staff` are seeded but unassigned until the team grows.

| Permission | super_admin | manager | staff | customer |
|---|:---:|:---:|:---:|:---:|
| `manage_courts` | ✓ | | | |
| `edit_pricing` | ✓ | ✓ | | |
| `edit_schedule` | ✓ | ✓ | | |
| `manage_bookings` | ✓ | ✓ | ✓ | |
| `issue_credits` | ✓ | ✓ | | |
| `walk_in_entry` | ✓ | ✓ | ✓ | |
| `view_own_bookings` | ✓ | ✓ | ✓ | ✓ |

### 1.3 Contextual Venue Scoping

Roles are assigned per venue via `venue_user_roles`. At launch with a single venue, all operator accounts are assigned `super_admin` at that venue. The table structure is identical whether the platform has one venue or fifty — no schema change is needed when expanding.

All admin API queries are filtered to the venue(s) the requesting user has a role assignment for. A user with no role assignment at a venue sees it as if it does not exist.

### 1.4 Session Security

- Access tokens are short-lived JWTs delivered to the web application in secure HTTP-only cookies.
- Refresh tokens are opaque random values stored only as hashes in PostgreSQL and delivered to browsers through HTTP-only cookies.
- Refresh tokens rotate on every successful refresh.
- Logout revokes the current auth session and active refresh token. Logout-all revokes every active session for the user.
- Reuse of a revoked refresh token is treated as a compromised session and revokes that session.

> **Architecture decision:** PostgreSQL-backed `auth_sessions` and `refresh_tokens` provide launch revocation. Redis remains a future scaling option for distributed cache/rate-limit workloads, not the primary revocation mechanism.

---

## 2. Authentication & Onboarding

The platform uses **two entirely separate authentication systems** that coexist under the same JWT verification layer:

| Dimension | Customer (OTP) | Admin (Password) |
|---|---|---|
| Roles | `customer` | `super_admin`, `manager`, `staff` |
| Login identifier | Phone number | Email address |
| Credential | WhatsApp OTP | Email + bcrypt password |
| Account creation | Self-serve (OTP flow) | Invitation by a venue super admin. The seed can bootstrap the first super admin. |
| Entry point | Booking page auth gate | `/admin/login` page |
| Password reset | Not applicable | Email reset token (no OTP cost) |
| `admin_credentials` row | Never created | Always required |
| JWT issued | ✓ (same format) | ✓ (same format) |

Both systems issue the same access-token shape and session model. The `requireAuth` middleware is auth-method-agnostic: it verifies the JWT signature, expiry, and subject/session claims. Role resolution always comes from `venue_user_roles` to `role_permissions`, regardless of how the token was obtained.

Authentication responses expose one effective `role` string and a separate `permissions` array. The canonical customer role is `customer`; venue-scoped assignments remain available as `venue_roles` on the current-user profile. These response fields support session state and UI decisions, but they do not replace venue-scoped server authorization.

---

### 2.1 Customer Auth — Three-Path OTP Flow

Authentication is triggered mid-funnel when a customer clicks "Confirm & Pay" on the booking page.

```
PATH A — First-time user (no account):
  Phone entry → OTP sent → OTP verified
    → users record CREATED (name = NULL, is_phone_verified = true)
    → JWT issued → next_step: "complete_onboarding"
  Name collection → POST /auth/onboarding { name }
    → users.name SET, onboarding_completed_at SET
    → next_step: "resume_booking"
  → Slot hold → Waiver → Payment

PATH B — Returning user (name already set):
  Phone entry → OTP sent → OTP verified
    → users record FOUND (name and onboarding_completed_at are set)
    → JWT issued → next_step: "resume_booking"
  → Slot hold → Waiver → Payment

PATH C — Already authenticated (valid session cookie):
  GET /users/me confirms the completed onboarding state → skip auth gate entirely
  → Slot hold → Waiver → Payment
```

**Onboarding completeness** is represented by `onboarding_completed_at` being set after a valid name is submitted. Protected onboarding routes additionally require both `users.name` and `onboarding_completed_at`.

> **Implemented browser-session behavior.** The frontend never reads a JWT from `localStorage` or other browser storage. Auth server actions write secure HTTP-only access and refresh cookies; proxy refresh is optimistic, while server pages and DAL operations verify the session with the backend.

### 2.2 OTP Verification — User Record Lifecycle

On `POST /auth/otp/verify`:
1. Verify the latest issued customer-login OTP against its hash, expiry, verification state, and attempt limit in `otp_requests`. A newer OTP supersedes every earlier code for the phone.
2. **Find or create** `users` record by phone (upsert on `phone`).
3. Set `is_phone_verified = true`.
4. Resolve `next_step` from the onboarding completion timestamp:
   - Onboarding completion timestamp is not set → `next_step = "complete_onboarding"`
   - Onboarding completion timestamp is set → `next_step = "resume_booking"`
5. Create an `auth_sessions` row with `auth_method = 'customer_otp'`, issue a short-lived access token, and set the initial rotating refresh token cookie. The effective role is `customer` with `view_own_bookings`, including when the identity has venue admin assignments (ADR-013).

OTP issuance uses a 30-second per-phone cooldown enforced under a PostgreSQL phone lock. Send and verify share a limit of five requests per IP per minute. The default OTP lifetime is five minutes, configurable through `OTP_TTL_SECONDS`.

### 2.3 Name Collection — `POST /auth/onboarding`

- Requires valid JWT; does NOT require `name IS NOT NULL`.
- Atomically sets `users.name` and `users.onboarding_completed_at = NOW()`.
- Idempotent: calling again updates the name.
- Returns `next_step: "resume_booking"`.

### 2.4 Customer Onboarding Middleware

| Middleware | Check | Used on |
|---|---|---|
| `requireAuth` | Valid JWT | All authenticated routes |
| `requireOnboarding` | `requireAuth` + `users.name IS NOT NULL` + `users.onboarding_completed_at IS NOT NULL` | Booking hold, waiver, payment, booking history, wallet, rewards |

---

### 2.5 Admin Auth — Credential-Based Flow

> [!NOTE]
> **Implementation Status:** The lifecycle APIs and screens are built. Live invitation and recovery mail require [Resend configuration](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email).

#### Account Provisioning

Admin accounts are invitation-only. A super admin uses the admin panel for a venue they administer:

```
POST /auth/admin/invitations { email, name, role, venue_id, resend }
  → Creates users record with name pre-set
  → Creates admin_credentials record (status = 'pending_activation')
  → Assigns venue_user_roles record
  → Generates an invitation token, stores a purpose-specific SHA-256 digest
  → Queues a Resend activation email with link:
    https://[domain]/admin/activate?token=[raw_token]
```

Activation tokens expire after **72 hours**. A matching pending request returns the existing invitation. Resending after the cooldown or after expiry issues a new link and revokes the previous one.

#### Account Activation (First-Time Password Set)

```
Admin clicks email link → /admin/activate?token=xxx
  → Frontend shows password creation form
  → POST /auth/admin/activate { token, password, password_confirm }
  → Backend looks up the invitation digest and checks purpose, state, and expiry
  → If valid and not expired:
      password_hash set, invitation consumed, onboarding completed
      status → 'active', force_password_change = false
      Admin signs in with the new password
  → If expired: show "Link expired — contact your admin"
```

#### Login Flow

```
Admin navigates to /admin/login
  → Enters email + password
  → POST /auth/admin/login { email, password }
  → Backend:
      1. Find admin_credentials by email
      2. Check status: suspended → 403; locked + locked_until > NOW() → 423
      3. bcrypt.compare(password, password_hash)
      4. If fail: increment failed_login_attempts
                 if attempts ≥ 10: status = 'locked', locked_until = NOW() + 30m
         If pass: reset failed_login_attempts = 0, update last_login_at + last_login_ip
      5. If force_password_change = true: JWT issued but next_step = "force_password_change"
         Otherwise: JWT issued, next_step = "admin_dashboard"
  → Access and refresh credentials are stored only in secure HTTP-only cookies.
  → Redirect to /admin
```

#### Password Reset Flow

```
Admin clicks "Forgot password" on /admin/login
  → Enters email → POST /auth/admin/forgot-password { email }
  → Queues well-formed requests before account lookup and returns a generic 200
  → Worker checks account eligibility and cooldown
  → Issues a purpose-specific reset token valid for one hour
  → Resend email link: /admin/reset-password?token=[raw_token]

Admin clicks email link → /admin/reset-password?token=xxx
  → Enters new password → POST /auth/admin/reset-password { token, password, password_confirm }
  → Backend:
      Look up the reset token digest and check account eligibility and expiry
      If invalid/expired: 400 INVALID_RESET_TOKEN
      If valid:
        Set new password_hash, consume the token, revoke outstanding tokens and sessions
        Set password_changed_at = NOW()
        force_password_change = false
        Admin signs in with the new password
```

**Note:** WhatsApp OTP is never used in the admin password reset flow. Reset is entirely email-based.

#### Security Controls

| Control | Detail |
|---|---|
| Password hashing | bcrypt, cost factor 12 |
| Password length | At least 8 characters, up to 72 UTF-8 bytes for new passwords |
| Rate limiting | 10 login requests per IP per minute, separate lifecycle limits, and database-backed invitation and reset cooldowns |
| Account lockout | 10 failed attempts → locked for 30 minutes |
| Token security | Separate purpose-bound SHA-256 digests. Encrypted email jobs clear their payload on terminal delivery outcomes. |
| Token expiry | Activation: 72 hours; Password reset: 1 hour |
| Force password change | The bootstrap account has a temporary password and must change it before using the admin console. Invitation activation sets an initial password and clears the requirement. |
| Suspension | Suspended credentials fail admin login, refresh, password recovery, and protected session checks. |
| HTTPS | All admin auth endpoints HTTPS only in production |

#### Account Deactivation / Suspension

```
Admin sets admin_credentials.status = 'suspended'
→ All future login attempts rejected with 403 ACCOUNT_SUSPENDED
→ Active admin-password sessions and refresh tokens are revoked atomically
→ Outstanding recovery links are revoked; reactivation requires a new sign-in
```

The Administrator accounts tab in People (`/admin/users`) is venue-scoped. Operators with `manage_courts` or Super Admin rights can edit names, email addresses and venue roles, suspend/reactivate accounts, clear lockouts and queue a forced password reset. The latter sets `force_password_change`, revokes admin-password sessions and queues a reset email in the same transaction. Global credential changes require authority at every affected admin venue. Super Admin role changes require Super Admin authority, self-suspension/demotion is rejected, and a usable Super Admin must remain at the venue. Linked customer OTP sessions remain independent during suspension.

Revoking an invitation link retains the pending account for explicit resend. Withdrawing the invitation closes it; a venue Super Admin can explicitly reinvite the same identity. Old links cannot activate either state. These operations and account management writes are audited transactionally.

---

### 2.6 Shared JWT Layer

Both customer OTP auth and admin password auth issue the same JWT format:

```json
{ "sub": "<user_id>", "sid": "<session_id>", "exp": <epoch> }
```

Authentication verifies the JWT and loads the persisted session. The session records whether it was created by customer OTP or admin password. Admin permissions require an eligible password session and a current venue assignment. Authentication responses expose the effective role and permissions for that session.

```
authenticate:
  1. Extract Bearer token from Authorization header
  2. Verify JWT signature (same secret for both auth paths)
  3. Check exp > NOW()
  4. Load the persisted session by `sid`, validate its state and user, and attach the session method to `req.auth`
  5. For admin-password sessions, verify credential eligibility and enforce forced password change

requireVenuePermission (edit_pricing):
  1. Authenticate the request (above)
  2. Require auth_method = 'admin_password'
  3. Load venue_user_roles for req.auth.subject at the target venue
  4. Load role_permissions for that role
  5. Check 'edit_pricing' permission exists → proceed or 403

requireOnboarding:
  1. Authenticate the request
  2. Check req.user.name IS NOT NULL and req.user.onboarding_completed_at IS NOT NULL → proceed or 403 ONBOARDING_INCOMPLETE
  (Note: provisioned admin users have both completion fields set, so this check
   trivially passes for all admins; requireOnboarding is only meaningful
   for customer-facing routes)
```

### 2.7 Route Protection Reference

| Route | Authentication | Onboarding | Venue permission | Notes |
|---|:---:|:---:|:---:|---|
| Landing page, `/venues/[slug]/book`, availability API | | | | Fully public |
| `POST /auth/otp/*` | | | | Customer OTP |
| `POST /auth/admin/login` | | | | Admin credential endpoint |
| `POST /auth/admin/activate`, `/auth/admin/reset-password` | | | | Purpose-specific token required |
| `POST /auth/admin/forgot-password` | | | | Generic acknowledgement for well-formed requests |
| `POST /auth/admin/invitations` | ✓ | | ✓ | Unrestricted password session and venue `super_admin` role |
| `/login` page | | | | Redirects away if already authenticated + onboarded |
| `/onboarding` page | ✓ | | | Redirects away if the completed onboarding state is present |
| `GET /users/me`, `POST /auth/onboarding` | ✓ | | | Auth but not onboarding required |
| `POST /auth/admin/change-password` | ✓ | | | Accessible even when `force_password_change` blocks other routes |
| `/admin/venues/:venueId/accounts/*`, `/admin/venues/:venueId/users/*` | ✓ | | ✓ | Unrestricted admin-password session; venue and resource-specific authorization (ADR-016) |
| `POST /bookings/hold`, waiver, payment | ✓ | ✓ | | Core booking actions |
| `/dashboard/bookings`, `/dashboard/wallet`, `/dashboard/rewards`, `/dashboard/profile` pages | ✓ | ✓ | | Protected customer pages |
| `PATCH /users/me` | ✓ | ✓ | | Owner-scoped self-service name update; only `name` is accepted |
| `/review/[id]` | ✓ | ✓ | | Booking owner also verified |
| `/admin/login` page | | | | Redirects away if already admin-authenticated |
| Ordinary `/admin/*` pages | ✓ | | ✓ | Eligible admin password session with forced change completed |

### 2.8 Edge Cases

> **Implemented route correction.** The public checkout page is `/venues/[slug]/book`; customer account pages live under `/dashboard/{bookings,wallet,rewards,profile}`. The older short route labels in the preceding reference table are historical product-plan terminology.

**Interrupted customer onboarding (OTP verified, name never submitted):**
JWT is valid. On return, `GET /users/me` returns `name: null` → frontend shows name collection. Same JWT works for `/auth/onboarding`. No re-OTP required within the 24h window.

**JWT expired during onboarding:**
User re-enters phone → OTP → existing `users` record found → `next_step: "complete_onboarding"` again. Same row reused.

**Profile edit after onboarding:**
An authenticated customer in the completed onboarding state may open `/dashboard/profile` and submit a normalized name to `PATCH /users/me`. The route uses the JWT subject for ownership, rejects unknown fields, and does not allow a customer to edit another user's record. Repeating the same name is safe; later edits do not move an existing `onboarding_completed_at` value. The current implementation supports only this completion state.

**Duplicate phone prevention:**
`users.phone` is `UNIQUE`. OTP verify is an upsert — same phone always resolves to the same `users` row.

**Duplicate email prevention:**
`admin_credentials.email` is `UNIQUE`. Admin provisioning endpoint returns `409 EMAIL_ALREADY_EXISTS` if email is already in use.

**Admin phone number:**
Admin users have a `users.phone` if they want one (for future WhatsApp communications), but it is not required and is not used for auth. Admins never go through OTP.

**Customer who later becomes an admin user:**
Existing identities can have customer history and admin assignments. Their OTP sessions remain customer-scoped and their password sessions can use the admin console. Invitations create new identities and do not merge accounts by email.

**Admin access to customer-facing routes:**
Admin users have `onboarding_complete = true` when their provisioned user record contains both the name and completion timestamp. They can therefore also access customer-facing routes (`requireOnboarding` passes). This is by design — admins may need to test the booking flow.

**Force password change blocking:**
If `admin_credentials.force_password_change = true`, admin login and refresh report `next_step: "force_password_change"`. The frontend redirects to the change-password screen. The backend returns `403 FORCE_PASSWORD_CHANGE_REQUIRED` for ordinary protected operations while permitting session profile, refresh, password change, and logout. A successful password change verifies the current password, revokes prior sessions and issues a replacement session before the redirect to `/admin`.

---

## 3. Scheduling System

### 3.1 Schedule Hierarchy

Availability is determined by layering three sources in order of precedence:

1. **Standard Operating Hours** (`schedules` table) — the default weekly template. Example: Mon–Sun, 06:00–22:00, 60-min slots.
2. **Daily Overrides** (`schedule_exceptions` table) — paint over any specific date. Types:
   - `closed` — no slots generated for that date.
   - `modified_hours` — custom open/close times for that date.
   - `blocked` — generated slots overlapping the specified range are unavailable.
   A venue-wide closure applies to every court. A court-specific hours exception takes precedence over venue-wide modified hours. Timed closures apply independently of the hours override.
3. **Existing Bookings** — confirmed sessions, walk-ins and unexpired holds occupy their stored time intervals. Slots that overlap an occupied interval are unavailable, including after a change to the slot grid.

### 3.2 Slot Generation Rule

Slots are generated on-the-fly by the backend. Only slots whose **entire duration fits within the open/close window** are created. Partial trailing windows are silently dropped.

Customer availability reports the effective venue-local hours and a schedule status for each active court. A venue-wide closure leaves the date picker available. A court with no usable schedule or a window too short for a full slot is unavailable for that date. Other courts keep their own schedules and slots. Timed exceptions disable overlapping slots, and internal exception notes stay in the admin calendar.

> **Example:** Open 09:00–12:00, slot duration 90 minutes → generates 09:00–10:30 and 10:30–12:00 only.

Changing the `slot_duration_mins` on a schedule takes effect immediately for future slot calculations. Existing reservations keep their stored times, and courts selected together must share the same slot intervals.

### 3.3 Rollover Logic (Advance Booking Window)

To prevent a "midnight rush," a **Rollover Trigger Time** is set per venue (e.g., 08:00 AM).

- Each day at rollover time, the next available day (at the edge of the advance window) becomes bookable.
- **Example:** Venue has a 7-day advance window and rollover at 08:00. On Monday at 08:00, slots for the following Monday become visible.
- Before rollover time, the furthest bookable day is `today + advance_booking_days - 1`.

---

## 4. Pricing Engine (Waterfall Logic)

All pricing is calculated server-side. The backend generates a price quote that is locked into the booking record and passed directly to the payment gateway. The user always pays exactly the quoted amount.

### 4.1 Unit-Based Calculation

A booking consists of one or more **slot units** where each unit = one court × one time slot. The total price is the sum of all unit prices after applying the waterfall logic to each unit individually, then applying the coupon to the total.

**Example:** Court 1 + Court 2, 9 AM–11 AM on a Sunday (2 courts × 2 slots = 4 units):

```
Court 1 / 9:00–10:00  → base ₹500 + weekend +20%              = ₹600
Court 1 / 10:00–11:00 → base ₹500 + weekend +20%              = ₹600
Court 2 / 9:00–10:00  → base ₹500 + indoor +10% + weekend +20% = ₹660
Court 2 / 10:00–11:00 → base ₹500 + indoor +10% + weekend +20% = ₹660
                                                  Subtotal       = ₹2,520
Coupon (-10%)                                                    = −₹252
                                                  Discounted     = ₹2,268
Tax (0.00% default)                                              = ₹0.00
                                                  Total          = ₹2,268.00
```

Each unit's price is stored as `booking_slots.unit_price` for display in receipts.

### 4.2 Calculation Sequence Per Unit

For each (court_id, slot_start_time) combination:

1. **Base Price** — Fetch the positive `base_prices.amount` for the court. The amount is per slot at every supported duration. A missing or invalid rate on an available slot fails the venue availability response for that date. A court needs a valid rate before activation.
2. **Applicable Modifiers** — Load active `pricing_rules`. Match slot weekday and venue-local start time, court scope, and the court environment where configured.
3. **Rule Priority** — Apply matching `time_modifier`, `court_modifier`, and `flash_sale` adjustments in descending priority. Equal priorities use creation time, then rule ID. Each adjustment uses the running unit price. A timed discount is a reduction that repeats during its time window on matching days and has no calendar expiry. The start is inclusive and the end is exclusive.
4. Store result as `unit_price` for this slot unit.

After all units are priced:

5. **Coupon Application** — If a valid coupon is provided, apply its flat or percentage discount to the sum of all unit prices. One coupon per booking. Invalid or unusable codes return `COUPON_INVALID`. Exhausted total or per-phone limits return `COUPON_LIMIT_REACHED`.
6. **Wallet Credits** — Deduct up to the user's available `wallet_credits` balance.
7. **Tax** — Applied as a percentage on `(subtotal − coupon_discount)`. The default tax rate is 0.00 (configured via `BOOKING_TAX_RATE`), meaning no tax is charged by default unless configured.

### 4.3 Price Preview

A lightweight `POST /bookings/price-preview` endpoint accepts the full selection (court IDs + slot times) and returns the complete price breakdown without creating any database hold. The frontend calls this to display live pricing as the user adjusts their selection. The quote from this endpoint is informational — the authoritative quote is generated again at hold time.

Guests can see provisional coupon savings. A signed-in quote also checks the per-phone limit using the account’s phone. Walk-in quotes use the player’s phone when supplied.

### 4.4 Quote Validity

The price quote is recalculated at hold time (Step 2 of the booking flow). The hold quote is locked into `bookings.total_amount` and used for the Razorpay order after applying wallet credits. The preview endpoint quote is advisory only.

Holds consume no coupon capacity. Successful online confirmations and cash walk-ins recheck eligibility and record the redemption in their booking transaction. The live check uses current activation, validity dates, and limits. If a coupon fails this check after Razorpay has captured payment, the hold is released, reserved credits are restored, and the capture enters refund processing. A confirmed redemption counts toward lifetime limits even if the booking is later cancelled.

---

## 5. Booking Flow & State Machine

### 5.1 Selection Model

A booking is a **session**: one date, one contiguous time range, covering one or more courts. Constraints:
- All selected courts share the same date, start time, and end time.
- Selected time slots must be consecutive with no gaps.
- At launch: 1 or 2 courts, 1 to N consecutive slots.

### 5.2 Full Booking Sequence

```
Step 1 — Browse & Select (no auth required)
  User views the booking page. Slot grids rendered per court.
  User selects court(s) and consecutive time slots.
  Selected date is synchronized to URL search param `?date=YYYY-MM-DD` for deep-linking.
  Uncommitted selection (courts, slot time range, applied promo code) persists in `sessionStorage` (`pb:draft:${venueId}`, version: 1, 2-hour TTL).
  On refresh, restored slots are validated against live server availability; unavailable/past slots are deselected with a user notice.
  Live price preview updates as selections change (price-preview endpoint).
  No database writes. No lock held.

Step 2 — "Confirm & Pay" clicked
  Frontend relies on the HTTP-only cookie session; it never reads a JWT from browser storage.

  IF valid JWT found:
    → Call GET /users/me to confirm token is live and onboarding is complete.
    → If onboarding is incomplete: show name collection screen.
      → POST /auth/onboarding { name }
      → Proceed to Step 3.
    → If onboarding is complete: skip auth gate entirely → go to Step 3.

  IF no valid JWT (or expired token):
    → Open Auth Gate bottom sheet.

    PATH A — First-time user:
      Phone entry (+91) → "Send OTP"
      OTP entry (6-digit) → "Verify OTP"
        → POST /auth/otp/verify
        → users record CREATED (name = NULL)
        → JWT issued, next_step: "complete_onboarding"
      Name collection screen
        → POST /auth/onboarding { name }
        → next_step: "resume_booking"

    PATH B — Returning user:
      Phone entry → "Send OTP"
      OTP entry → "Verify OTP"
        → POST /auth/otp/verify
        → users record FOUND (completed onboarding state is present)
        → JWT issued, next_step: "resume_booking"

Step 3 — All-or-Nothing Lock (authenticated + onboarding complete)
  Frontend sends the full selection to POST /bookings/hold.
  JWT is required (requireOnboarding middleware enforced).
  user_id is taken from the JWT — no session_id.

  Backend pre-validation (before any DB write):
    a. All court_ids belong to the venue and are active.
    b. slot_start_times are consecutive (no gaps).
    c. Each slot exists in the generated slot array for that date.
    d. Velocity check: user_id holds fewer than 2 pending bookings.
    e. Past Slot Protection: For same-day bookings, slot_start_times must be in the future relative to the venue timezone. If any slot start time has already elapsed, the request is rejected with a `400 Bad Request` containing the validation code `SLOT_IN_PAST`.

  Backend lock phase (single DB transaction):
    e. Sort all N×M units by (court_id, slot_start_time).
    f. SELECT ... FOR UPDATE on all slot units.
    g. If any unit is taken: rollback → return 409 with unavailable list.
    h. If all free: INSERT bookings row + N×M booking_slots rows.
       status = 'pending_payment', expires_at = NOW() + 10 minutes.

  Returns: booking_id, price_quote, expires_at.
  The 10-minute clock starts now.

Step 4 — Checkout Summary & Waiver
  Full order summary: courts, date, session time range, per-unit prices.
  Wallet credit toggle (if balance > 0; deferred, Gap 6.1).
  Coupon field.
  One mandatory combined acknowledgement (separate mandatory checkboxes deferred, Gap 6.2), covering:
    1. Time acknowledgment (exact date, start, end, AM/PM explicit).
    2. No-cancellation / no-refund policy acceptance.
  POST /bookings/:id/waiver on confirmation.
  Waiver logged: user_id, IP, server-side timestamp.

Step 5 — Payment
  PATH A — Wallet-Only (gateway amount is zero):
    Deduct credits, confirm booking immediately.

  PATH B — Razorpay UPI:
    POST /bookings/:id/initiate-payment
    Razorpay Standard Checkout modal.
    Confirmation via signed webhook or a server-verified Checkout response backed by a captured payment.

Step 6 — Confirmation
  booking.status → 'confirmed'
  All booking_slots.status → 'confirmed'
  Store the booking PIN and show it to the owner on the web receipt.
  Issue eligible rewards and schedule enabled reminder and review notifications.
```

An immediate WhatsApp confirmation and receipt is a planned notification. The current booking flow generates the web receipt and schedules the existing reminder and review types.

### 5.3 Unavailability Reporting

When the lock phase fails because one or more slot units are taken, the backend returns the specific unavailable units. The frontend uses this to highlight just the taken slots without clearing the user's entire selection — the user can adjust and retry immediately.

```json
{
  "error": {
    "code": "SLOTS_UNAVAILABLE",
    "message": "Some of your selected slots were just taken.",
    "unavailable": [
      { "court_id": "<uuid>", "court_name": "Court 2", "slot_start_time": "10:00" },
      { "court_id": "<uuid>", "court_name": "Court 2", "slot_start_time": "11:00" }
    ]
  }
}
```

### 5.4 Anti-Hoarding — Velocity Check

A user cannot hold more than **2 bookings in `pending_payment` state simultaneously**, regardless of how many courts or slots each booking contains. The check uses `user_id` from the JWT exclusively — no session-based check.

### 5.5 Slot Expiry (Background Sweeper)

Runs every 30 seconds. Finds bookings where `status = 'pending_payment'` AND `expires_at < NOW()`.

For each expired booking:
1. Rollback wallet credits if any were applied.
2. Update `bookings.status → 'expired'` and all child `booking_slots.status → 'expired'` in one transaction.

All slot units for all courts in the booking are released simultaneously.

---

## 6. Edge Cases & Exception Handling

### 6.1 Stale Payment (Phantom Booking)

**Scenario:** User pays at minute 9. The bank takes 3 minutes to process. By minute 10, the sweeper expires all slot units. At minute 12, Razorpay sends the `payment.captured` webhook, but one or more slot units have since been rebooked by another user.

**Resolution Sequence:**
1. Verify the Razorpay capture and the booking and payment association.
2. Leave the hold expired and the slots released, even when the time remains free.
3. Restore any still-reserved wallet credits and queue a refund for the unapplied captured amount.
4. Show refund progress on the expired booking detail. Automated admin alerts and WhatsApp messages about the late capture remain outside this flow.

### 6.2 Duplicate Webhook

**Scenario:** Razorpay sends the capture signal three times for the same transaction.

**Resolution:** The webhook endpoint stores the unique event ID. The booking transaction applies each valid capture once even if Checkout verification and different events report it concurrently.

### 6.3 AM/PM Booking Error Prevention

The checkout screen displays the full session time in an unambiguous format (e.g., "Sunday, 11 May — 9:00 AM to 12:00 PM, 3 hours") and requires a mandatory acknowledgment checkbox before the Pay button activates.

### 6.4 Planned Schedule Interruptions

Operators with `edit_schedule` use Date Exceptions to close a day, modify hours or close a time interval on one court or all courts. The effective calendar governs availability and operating capacity. See [Operational metrics](#1032-operational-metrics).

### 6.5 Walk-in Entry

An operator with `walk_in_entry` selects courts and consecutive slots for the venue's current day. The first slot can be in progress if time remains and the full interval is free. The system:
1. Matches the player by normalized phone or creates an unverified user. OTP verification and onboarding remain part of the customer's own sign-in flow.
2. Inserts one `bookings` row + all N×M `booking_slots` rows with `status = 'walk_in'`.
3. Records the cash received once it matches the current server quote.
4. Issues eligible rewards and queues configured notifications in the booking transaction.

Walk-in submissions carry an idempotency key so the operator can retry a lost response safely. The server checks the selected interval for conflicts before writing.

---

## 7. Cancellation Policy & Wallet Credits

### 7.1 No-Cancellation Policy

All bookings are **100% non-refundable** once confirmed. Users acknowledge this at checkout.

### 7.2 Force Majeure / Business-Initiated Cancellations

When the **business** must cancel (flood, power outage, court damage), the Admin initiates the cancellation workflow:

1. An administrator with `manage_bookings` and `issue_credits` at the booking venue selects an upcoming confirmed or walk-in booking and supplies a cancellation reason and UUID submission key. As the wallet is global, `issue_credits` is also required across the customer's associated venues.
2. System verifies that the session has not started yet. **Admin cancellations are strictly restricted to bookings where the current time is before the local session start time.**
3. System atomically updates `bookings.status` and every child `booking_slots.status` → `cancelled`.
4. Instead of a bank refund (which incurs gateway fees), the system:
   - Calculates the full recorded INR settlement (successful applied Razorpay payment plus redeemed wallet credits, wallet-only settlement, or recorded cash walk-in total), less any processed refunds. Pending refunds or inconsistent settlements require review.
   - Inserts a positive `wallet_transactions` record of type `credit_issued`, attributed to the operator, venue and submission key. A zero-value booking is cancelled with an audit event and no wallet movement.
   - Increments `users.wallet_credits` by the credit amount.
5. Voids scheduled and claimed notifications for the cancelled booking. The dispatcher rechecks eligibility before sending. Already-submitted provider messages may still be delivered. The automatic WhatsApp cancellation and credit notice is deferred. Operators can inform the customer through existing support channels.
6. Credits are available for the user's next booking. The customer wallet-credit toggle is deferred (Gap 6.1); existing checkout automatically applies available credits.

The booking, slots, wallet balance, ledger, notification voiding and administrative audit commit together. An equivalent submission is replayable without duplicate credits. Previously issued rewards retain their current lifecycle and confirmed coupon redemptions retain their usage history.

### 7.3 Completed Bookings Terminal Lock

Once a booking transitions to the `completed` status, it is locked. **Completed bookings are terminal and can never be cancelled or refunded.** If any customer service issues arise post-session, they must be addressed using manual wallet credit adjustments rather than mutating the booking status to `cancelled`.

An operator with `issue_credits` issues positive INR credits to a venue-associated customer with a required reason and optional related booking. A UUID submission key prevents duplicate issuance. The balance, ledger entry, audit event and wallet-credit notification are committed atomically. The credit itself remains valid if notification delivery fails.

### 7.4 Completion Processor Ownership

The booking lifecycle service owns completion transitions. The in-process scheduler runs the completion sweep periodically, and the manual cleanup script delegates to the same service. It transitions past `confirmed` and `walk_in` bookings whose scheduled play windows have ended to `completed`. All API GET routes and web requests are strictly read-only and must never perform lazy write-through updates to the booking status.

---

## 8. Automated Notification Matrix

All notifications are delivered via the **Meta WhatsApp Cloud API (direct integration)**. All outbound messages use pre-approved Meta templates. See `docs/integrations/01-WHATSAPP-INTEGRATION.md` for template category definitions, cost structure, and setup details.

**Implemented; live activation of the existing Meta integration is pending:**

| Trigger | Recipient | WhatsApp Template Category | Charged? | Notes |
|---|---|---|---|---|
| OTP Request | User | **Authentication** | Yes, ~₹0.115–0.145 | Provider implemented in `otp.provider.js`; production delivery pending |
| Wallet Credit Issued | User | **Utility** | Free if within CSW; else ~₹0.16 | Account balance update; manual credit outbox built, live template setup pending |
| Reminder (T−24 hours) | User | **Utility** | Free if within CSW; else ~₹0.16 | Scheduled in PostgreSQL outbox at confirm; dispatched by core scheduler (ADR-011) |
| Reminder (T−2 hours) | User | **Utility** | Free if within CSW; else ~₹0.16 | Scheduled in PostgreSQL outbox at confirm; dispatched by core scheduler (ADR-011) |
| Review Request (post-session) | User | **Utility** | Free if within CSW; else ~₹0.16 | Scheduled targeting session-end UTC; dispatched when booking completes (ADR-011) |

> **18% GST** applies on top of all WhatsApp template message charges billed in India.

**Deferred — not built at launch:**

| Trigger | Status | Notes |
|---|---|---|
| Booking Confirmed (T=0) | **Deferred** | Additional utility receipt notification; web booking confirmation remains available |
| Force Majeure Cancellation | **Deferred** | Additional automatic cancellation and credit notice; the cancellation transaction remains current-scope work |
| Phantom Booking Apology | **Deferred** | Additional late-capture refund notice; payment reconciliation and refund handling remain available |
| Inbound support messages | **Deferred** | Not built at launch (no inbound WhatsApp webhook route or support inbox UI exists in codebase) |
| Timed discount / Loyalty Promo | **Deferred** | Marketing campaign template dispatcher deferred |

> **Scheduled Notifications Architecture (ADR-011):** The scheduling infrastructure, PostgreSQL outbox table (`notifications`), per-venue toggle configuration (`notification_settings`), and in-process outbox dispatcher sweeper (`dispatch-due-notifications` in `core/scheduler.js`) are fully built. In `dry_run` mode (default), the dispatcher logs messages and marks them sent. Delivery activates automatically when `NOTIFICATIONS_TRANSPORT_MODE=live` is configured with approved Meta templates.

> **Future Enhancement — Inbound Support:** When support volume justifies a structured inbox, implement the inbound webhook handler and admin notification channel before enabling the Meta webhook configuration.

---

## 9. Legal Compliance — Digital Waiver

The checkout flow includes a mandatory digital waiver step that cannot be bypassed. The system logs:

| Field | Source |
|---|---|
| `waiver_accepted` | Boolean, must be `true` to proceed |
| `waiver_accepted_at` | Server-side timestamp (not client-provided) |
| `waiver_ip_address` | Extracted from the request headers |
| Verified phone number | From the completed OTP session |

The waiver text covers: liability for physical injury, the no-refund policy, and acknowledgment of the specific booking time.

---

## 10. Admin Operations

### 10.1 Schedule Management

Operators with `edit_schedule` at the venue can:
- Create, update, and deactivate operating hours per court, with one active template per court and weekday.
- Create, update, and delete date-specific exceptions for today or a future date. Past exceptions remain available for review.
- Change slot duration — takes effect immediately for all future uncreated slots.

Weekly hours and date exceptions lock relevant pending bookings before rechecking commitments. Calendar changes that would newly displace an in-progress or future customer session or an active hold return a conflict with the affected booking.

Operators can filter daily exceptions by date and explicit court assignment. Selecting all courts includes venue-wide exceptions. For each date and scope, one full-day closure or hours override can coexist with non-overlapping timed closures. Modified hours retain each court's weekly slot duration, or use 60 minutes without a matching template. A court-specific exception must fit a full slot on that court. A venue-wide exception must fit a full slot on at least one active court governed by that window. The editor identifies affected courts that cannot fit a full slot.

Admins with `manage_courts` may edit court name, nullable surface type and operational status from `/admin/courts`. Offline disables new reservations until the court is reactivated. Use Date Exceptions for date-specific interruptions. Changing to Offline conflicts with in-progress or future confirmed bookings, walk-ins and unexpired holds on that court, including multi-court bookings. Completed, cancelled and ended reservations and expired holds do not prevent closure. Existing schedules and Date Exceptions apply after reactivation. Status updates use the existing reservation/calendar lock and synchronize with pending booking confirmation. Stale conflicting edits require the operator to reload court details. Court identity and static images are retained when metadata changes.

### 10.2 Pricing Management

Admins with `edit_pricing` at the venue can set court base rates and preview the effective price for any venue-local date and start time. The preview shows matching adjustments, the price before coupon and tax, and the total with tax. It does not check availability. Admins can add, edit, activate, or deactivate venue coupons and pricing rules in the dashboard. The adjustment editor accepts a positive amount, a direction and a unit. Operators can target all courts or one court, select weekdays, and limit the adjustment to a local time window. More options contains the environment and numeric priority. Save adjustment activates a new rule and preserves the status of an existing rule. Save as inactive excludes a rule from pricing until activation. Deactivate is reversible. Delete rule permanently removes a rule after confirmation and records its previous definition in the audit log. Base rate, rule and discount value edits take effect on the next quote. Existing holds keep their quoted amounts subject to coupon eligibility at payment confirmation. Confirmed bookings retain their recorded amounts. Platform-wide coupons are provisioned through the operational CLI.

### 10.3 Basic Admin Reporting (Launch)

The admin dashboard surfaces the following at launch:

- Bookings list: filterable by date, court, status.
- Today's revenue total and booking count.
- Active court count, venue-wide unexpired `pending_payment` hold count, court utilization and today's court grid/activity. Today's booking count includes confirmed, walk-in and completed customer reservations.
- User lookup by phone: booking history, wallet balance.

Customer lookup requires `manage_bookings` at a venue where the customer has booking history. This permission also grants access to that venue's booking and reward history. `issue_credits` grants wallet history and manual credit issuance, and `manage_courts` grants phone-number changes. Global wallet and phone changes require these permissions across the customer's associated venues. Phone changes preserve identity and history, require verification of the unique replacement number, revoke OTP sessions and invalidate outstanding codes. Coupon limits count previous redemptions by the customer identity as well as the phone number, retaining original redemption records.

#### 10.3.1 Financial Revenue Source of Truth
* **Rule**: All financial revenue reporting must be derived from the `payments` table.
* **Calculation**: Sum captured amounts where `payments.gateway = 'razorpay'` and `payments.status = 'success'`, then subtract all processed refund amounts associated with those captured payments and add successful cash payments. Today's cohort is defined by `captured_at` for Razorpay and `created_at` for cash, within the half-open interval between consecutive venue-local midnights. Wallet settlement, failed and initiated payments are excluded from new revenue.
* **Implementation**: `GET /admin/venues/:venueId/overview` exposes a consistent venue-scoped snapshot to administrators with `manage_bookings`.
* **Note**: Bookings and slot statuses are used strictly for court utilization and operational metrics (e.g. counting past vs. upcoming sessions), never as the financial source of truth.

#### 10.3.2 Operational metrics

Utilization is customer-reserved court-minutes (confirmed, walk-in and completed stored intervals) divided by the full generated operating court-minutes of currently active courts, expressed as a percentage. Full closures and timed Date Exceptions reduce operating capacity. Unexpired holds appear in the grid and pending-hold count without contributing utilization. Stored intervals are intersected with eligible operating intervals and overlapping portions counted once. No operating capacity produces N/A; available capacity without customer reservations produces 0%. Daily activity retains the stored booking interval and historical status even after calendar changes.

---

## 11. Review System

### 11.1 Review Eligibility
* **Single Source of Truth**: A user is eligible to write a review for a booking **if and only if** `booking.status === 'completed'`. Both frontend display (the "Rate Session" action) and backend API validation (`POST /api/v1/reviews`) must enforce this exact check.

### 11.2 Review Submission

The review screen allows:
- Star rating (1–5), required.
- Free-text comment, optional.
- Court selfie photo upload, **deferred** — the `photo_url` column exists in the schema; the upload feature and Cloudflare R2 integration for reviews is added post-launch.

One review is permitted per booking. The existing protected moderation API allows authorized staff to suppress a review from public display (`is_published = false`) without editing its content. The admin moderation UI and database-backed public landing review publication are deferred together.

> **Note on review triggers:** Review links can be surfaced in My Bookings after a session ends. Automated WhatsApp review requests have a built PostgreSQL outbox and dispatcher; actual delivery is pending Meta utility-template setup and live activation.

### 11.3 Review Page Lifecycle

`/review/[booking_id]` resolves its state **server-side before rendering** (`web/src/lib/services/reviewStatus.js`), so a visitor is never shown a form that cannot be submitted:

| Resolved state | Condition | Rendered view |
|---|---|---|
| `unauthorized` | No session | Sign-in gate; login link carries `?next=` back to the review page |
| `not_found` | Booking missing, not owned, or malformed id | Not-found card (existence never leaked) |
| `forbidden` | Booking readable but owned by another user (staff view) | Access-denied card |
| `not_completed` | Booking is pending/confirmed/walk-in | "Session not played yet" card linking to the booking |
| `not_reviewable` | Booking cancelled or expired | "Can't be reviewed" card |
| `already_reviewed` | `GET /reviews/me` returns a review | Submitted state (stars, comment, submission date) |
| `form` | Completed, owned, unreviewed | The review form with real court/venue/session context |

The submitted state is intentionally identical for a fresh submission and a return visit — the submit action returns the canonical reviewed state and the next visit reads the stored review, so a single unified view guarantees no divergent success flash. Duplicate submissions (double-click, second tab) surface the backend's 409 and settle on the same submitted state.

---


## 12. Reward Engine

> **Implemented reward model (authoritative).** A confirmed booking can issue a pending reward instance whose precomputed prize type is `no_prize` or `voucher`. Vouchers are external venue offers: reveal atomically issues a unique `RWD-XXXXXXXX` code and validity window, and authorized staff record redemption. Rewards never change wallet credits, create coupons, or produce free-booking fulfillment. The customer UI is the scratch-card overlay. See ADR-010 and `docs/specs/01-DATABASE-SCHEMA.md` Domain F.

> **Design principle:** The reward system is a pluggable engine. Each confirmed booking directly triggers active reward mechanisms (`scratch_card`). Disabling or configuring mechanisms is an admin configuration action.

### 12.1 Core Concepts

| Concept | Description |
|---|---|
| **Mechanism** | A configured reward experience. Defined in `reward_mechanisms`. Example: "Post-Booking Scratch Card". |
| **Trigger Event** | What causes a mechanism to fire. Only `booking_confirmed` is active at launch. |
| **Instance** | A single user's reward generated by a trigger. One instance is created per booking per active mechanism. Stored in `reward_instances`. |
| **Outcome** | The specific prize the user receives. Pre-computed server-side at issuance. Never exposed until the user reveals. |
| **Reveal** | The user interaction that exchanges the pending instance for its outcome and triggers prize fulfillment. |

### 12.2 Instance Issuance

When a booking is confirmed (status → `confirmed`), the backend queries all `reward_mechanisms` where:
- `venue_id` matches the booking's venue
- `trigger_event = 'booking_confirmed'`
- `is_active = true`
- `NOW()` is within `valid_from` and `valid_until` (if set)

For each matching mechanism, one `reward_instances` row is inserted atomically inside the same database transaction that confirms the booking. This guarantees:
- No booking is confirmed without its reward instance(s).
- No orphaned instances exist without a confirmed booking.
- Duplicate webhook signals (idempotent confirm) do not create duplicate instances — the `UNIQUE (booking_id, mechanism_id)` constraint silently prevents re-insertion.

**Issuance also applies to walk-in bookings** confirmed by an admin.
**Instances are never created for** expired or cancelled bookings.

### 12.3 Outcome Pre-computation

At issuance time, the backend runs a server-side weighted random draw against `config.prizes` and selects a winning prize. The result is stored in `reward_instances.outcome` as JSONB.

```
outcome example:
{ "prize_id": "p2", "label": "Free Iced Coffee", "type": "voucher", "terms": "Show this voucher at the café counter." }
```

The draw is performed server-side every time. The frontend receives only the mechanism type and a token representing the instance — never the outcome. The outcome is revealed only when the user calls the reveal endpoint.

**Probability validation:** Before any `reward_mechanisms` record is saved (create or update), the backend validates that all prize probabilities sum to exactly 1.0. Rejected with a `400` error if they do not.

**Prize pool isolation:** Each instance stores a `config_snapshot` — a frozen copy of the mechanism's `config` at issuance time. If an admin later edits the prize pool (e.g., increases win probability), existing unrevealed instances retain their original outcome. The edit affects only future issuances.

### 12.4 Reveal Flow

1. User opens the reward overlay and sees a pending scratch card.
2. User interacts with the UI (scratches the card).
3. Frontend calls `POST /rewards/instances/:id/reveal`.
4. Backend verifies:
   - Instance belongs to the authenticated user.
   - `status = 'pending'`.
   - `expires_at > NOW()` (not expired).
5. Backend marks `status = 'revealed'`, sets `revealed_at`.
6. Backend atomically materializes the voucher code and validity window when the prize is a voucher.
7. Backend returns the `outcome` in the response — this is the first time the client sees it.
8. Frontend animates the reveal to land on the returned outcome (scratch reveals the prize). The animation is purely cosmetic — it does not affect the result.

### 12.5 Voucher issuance and redemption

Reveal updates the reward instance and, for a voucher outcome, issues a unique voucher code and validity window in the same transaction.

| Prize type | Reveal result |
|---|---|
| `no_prize` | Display the revealed outcome; no voucher is issued. |
| `voucher` | Display the voucher code, terms and expiry. Authorized staff record redemption through the venue-scoped redemption operation. |

A reveal failure rolls back the transaction, leaving the pending instance retryable. Redemption is guarded by ownership of the venue permission, reveal state, validity and single-redemption checks. A voucher is an external venue offer and has no wallet or booking-price effect.

### 12.6 Instance Expiry

Unrevealed instances with `expires_at < NOW()` are swept by the background job. The sweeper updates `status = 'expired'`. Expired instances are never fulfillable and are removed from the user's active rewards screen.

The `instance_expiry_days` is configured per mechanism (default: 7 days). A shorter window creates urgency; a longer window reduces churn.

### 12.7 Adding or Switching Mechanisms

| Change | Required Action |
|---|---|
| Activate scratch cards | Create/enable a `reward_mechanisms` row with `type = 'scratch_card'` |
| Disable scratch cards | Set `reward_mechanisms.is_active = false` |
| Disable all rewards | Set all mechanisms to `is_active = false`; no instances generated |
| Add a new mechanism type | Add enum value; write frontend component; no schema or table changes |

### 12.8 Admin Controls

| Action | Permission |
|---|---|
| Create / edit / deactivate mechanisms | `edit_pricing` |
| Edit prize probabilities (config JSONB) | `edit_pricing` |
| View a user's reward instance history | `manage_bookings` |
| Manually expire an instance | `manage_bookings` |
| Record voucher redemption | `manage_bookings` |
