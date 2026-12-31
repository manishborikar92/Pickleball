# Pickleball Platform — API Specification

All endpoints are served under `/api/v1`. The backend is the single authority on pricing, availability, and booking state. The frontend never bypasses or replicates this logic.

> **Implementation status:** the backend implements Root, Authentication, Onboarding, User Profile, Booking, Venue/Availability, Payment/Refund, Review (Section 9), Admin operations (Section 10), Reward operations (Section 11) and Notifications (Section 12). The operator guide uses the existing session and venue reads. Its protected screenshot handler belongs to the Next.js application.

---

## 1. Authentication & Headers

### Auth Scheme

| Header | Required On | Value |
|---|---|---|
| `Authorization` | Protected routes | `Bearer <access_token>` |
| `Content-Type` | POST/PATCH/PUT | `application/json` |

### Token Lifecycle

- Access tokens are short-lived JWTs sent as `Authorization: Bearer <access_token>` on protected API calls.
- Refresh tokens are opaque, rotating values stored in HTTP-only cookies under `pb_refresh_token`.
- Refresh tokens are stored only as hashes in PostgreSQL.
- `POST /auth/refresh` rotates the refresh token and returns a new access token.
- `POST /auth/logout` revokes the current browser/device session.
- `POST /auth/logout-all` revokes all active sessions for the authenticated user.

> PostgreSQL-backed sessions supersede the earlier 24-hour access-token-only approach. Redis remains a future scaling option, not the primary launch revocation mechanism.

### Permission Guards

Protected routes validate the persisted authentication session. Administrative venue-permission guards require an eligible admin-password session and resolve the requesting user's role at the current venue via `venue_user_roles`, then check `role_permissions` for the required capability.

### Authenticated User Role Contract

Every session-creating response (`POST /auth/otp/verify`, `POST /auth/admin/login`, and `POST /auth/refresh`) returns one effective `user.role` string plus a separate `user.permissions` array. The canonical customer role is `customer`; `customer_auth` is not a role in the domain model. The `/users/me` profile and onboarding response also expose the effective `role`. Admin-password profiles expose venue-scoped assignments in `venue_roles`, while customer OTP profiles have an empty `venue_roles` array. The top-level role is a response/UI summary; server authorization continues to resolve the requested venue's permissions from the database.

### Permission Errors

| Status | Meaning |
|---|---|
| `401 Unauthorized` | Missing or invalid token |
| `403 Forbidden` | Valid token but the user's role does not have the required permission |

---

## 2. Auth Endpoints

### `POST /auth/otp/send`

Sends an OTP to the provided phone number via WhatsApp. The same number has a 30-second resend cooldown. Send and verify share an IP-based quota of five requests per minute.

**Body:**
```json
{ "phone": "+919876543210" }
```

**Response `200`:**
```json
{
  "success": true,
  "message": "OTP sent",
  "data": {
    "phone": "+919876543210",
    "expires_in_seconds": 300,
    "resend_after_seconds": 30,
    "sandbox_otp": "123456"
  }
}
```
*Note: `sandbox_otp` is only returned when `OTP_MODE=sandbox`.*

**Errors:** `400` for invalid phone or active per-phone cooldown, `429` for the OTP IP quota. Cooldown errors include `data.code = "OTP_COOLDOWN"` and `data.retry_after_seconds`. OTP IP-quota errors include `data.code = "OTP_RATE_LIMITED"` and `data.retry_after_seconds`. The web countdown uses these fields for recovery.

---

### `POST /auth/otp/verify`

Verifies the latest issued, unused customer-login OTP, creates a customer-scoped auth session, sets the refresh-token cookie, and returns an access token. Creates the `users` record if this phone has never been verified before. Returns a `next_step` field that tells the frontend exactly where to navigate — the frontend should not compute this routing logic independently. A resend supersedes earlier codes, which remain ineligible after the newest code has been consumed.

**Body:**
```json
{ "phone": "+919876543210", "otp": "482931" }
```

**Response `200`:**
```json
{
  "success": true,
  "message": "OTP verified",
  "data": {
    "access_token": "<jwt>",
    "expires_in": 900,
    "user": {
      "id": "<uuid>",
      "phone": "+919876543210",
      "name": null,
      "is_new_user": true,
      "onboarding_complete": false,
      "role": "customer",
      "permissions": ["view_own_bookings"]
    },
    "next_step": "complete_onboarding"
  }
}
```

**Cookie:** `Set-Cookie: pb_refresh_token=<opaque-token>; HttpOnly; SameSite=Lax; Path=/api/v1/auth`

**`next_step` values:**

| Value | Meaning | Frontend action |
|---|---|---|
| `complete_onboarding` | Onboarding completion timestamp is absent | Show name collection screen |
| `resume_booking` | Onboarding completion timestamp is present | Continue checkout or the validated login destination |

The session records `auth_method = 'customer_otp'` and exposes `role: "customer"` and `permissions: ["view_own_bookings"]` for every identity. Administrative access requires email/password authentication and current venue permissions (ADR-013).

**Errors:** `400 OTP_INVALID` for incorrect codes, `400 OTP_EXPIRED` for missing, expired or consumed challenges, `400 OTP_ATTEMPTS_EXCEEDED` for the per-code attempt limit, and `429 OTP_RATE_LIMITED` for the shared IP quota.

---

### `POST /auth/onboarding`

*Protected (requires JWT; does NOT require onboarding to be complete).* Collects the user's name and marks onboarding as done. Idempotent — calling it again updates the name.

**Body:**
```json
{ "name": "Arjun Mehta" }
```

**Validation:** Name must be 2–100 characters, non-empty after trimming.

**Response `200`:**
```json
{
  "success": true,
  "message": "Onboarding complete",
  "data": {
    "user": {
      "id": "<uuid>",
      "phone": "+919876543210",
      "name": "Arjun Mehta",
      "onboarding_complete": true,
      "role": "customer",
      "venue_roles": [],
      "permissions": ["view_own_bookings"]
    },
    "next_step": "resume_booking"
  }
}
```

**Errors:** `400 INVALID_NAME` if name fails validation.

---

## 3. Admin Auth Endpoints

These endpoints serve non-customer roles (`super_admin`, `manager`, `staff`) only. They use email + password credentials managed in the `admin_credentials` table. WhatsApp OTP is never involved.

Lifecycle errors use the standard error envelope with a machine-readable code in `data.code`. New passwords require at least 8 characters, at most 72 UTF-8 bytes, and exact confirmation. Reset and change require a different password from the current one.

### `POST /auth/admin/login`

*Public.* Authenticates an admin user with email and password.

**Body:**
```json
{ "email": "manager@baselinearena.in", "password": "SecurePass123!" }
```

**Response `200`:**
```json
{
  "success": true,
  "message": "Admin login successful",
  "data": {
    "access_token": "<jwt>",
    "expires_in": 900,
    "user": {
      "id": "<uuid>",
      "email": "manager@baselinearena.in",
      "name": "Ravi Kumar",
      "role": "manager",
      "force_password_change": false,
      "permissions": ["edit_schedule", "edit_pricing", "manage_bookings", "issue_credits"]
    },
    "next_step": "admin_dashboard"
  }
}
```

**`next_step` values:** `admin_dashboard` or `force_password_change`. A restricted session can use `GET /users/me`, refresh, change its password, and sign out. Other protected operations return `403 FORCE_PASSWORD_CHANGE_REQUIRED`.

**Errors:**

| Code | HTTP Status | Description |
|---|---|---|
| `INVALID_CREDENTIALS` | 401 | Email not found or password incorrect (intentionally vague) |
| `ACCOUNT_SUSPENDED` | 403 | Account is suspended by an admin |
| `ACCOUNT_LOCKED` | 423 | Too many failed attempts; includes `locked_until` in response body |
| `ACCOUNT_NOT_ACTIVATED` | 403 | Activation email not yet completed |

**Security:** Failed attempts are tracked atomically per credential. After 10 failures the account is locked for 30 minutes. Login allows 10 requests per IP per minute, in addition to the global limiter.

---

### `POST /auth/admin/invitations`

*Protected.* Requires an unrestricted admin password session and a current `super_admin` assignment at `venue_id`.

**Body:**
```json
{
  "name": "Ravi Kumar",
  "email": "manager@baselinearena.in",
  "venue_id": "<uuid>",
  "role": "manager",
  "resend": false
}
```

`role` is `staff`, `manager`, or `super_admin`. `resend` defaults to false. HTTP `201` creates the invited account and queues the email. HTTP `200` returns a matching open invitation. HTTP `202` queues a replacement link after reissue or expiry. Explicit reissue of an open link has a five-minute cooldown. The previous link is revoked when the replacement is issued. Revoked and withdrawn invitations require explicit `resend: true` for the original venue and role; ordinary retries return `409 INVITATION_REVOKED`.

The response data contains `user_id`, `status: "invited"`, `delivery` (`pending`, `accepted`, `failed`, or `cancelled`), and `expires_at`. Accepted indicates provider acceptance. Errors include `401`, `403`, `409 EMAIL_ALREADY_EXISTS`, `429`, and `503` when email is disabled. Issuance is capped at ten per actor per 15 minutes across API instances.

---

### `POST /auth/admin/activate`

*Public (activation token acts as credential).* Sets the initial password for a newly provisioned admin account.

**Body:**
```json
{
  "token": "<raw-activation-token-from-email>",
  "password": "MyNewSecurePass1!",
  "password_confirm": "MyNewSecurePass1!"
}
```

**Response `200`:**
```json
{
  "success": true,
  "message": "Admin account activated",
  "data": { "next_step": "admin_login" }
}
```

The 72-hour token is consumed atomically with password setup. Errors include `400 INVALID_ACTIVATION_TOKEN` for malformed, expired, revoked, reused, or wrong-purpose tokens, plus `400 PASSWORD_MISMATCH` and `400 PASSWORD_TOO_WEAK` for password validation.

---

### `POST /auth/admin/forgot-password`

*Public.* Queues reset requests before account lookup. Well-formed requests get the same `200` whether the address is unknown, ineligible, duplicated, or eventually sent. Malformed emails receive `400`, IP limit responses use `429`, and disabled email returns `503` uniformly.

**Body:**
```json
{ "email": "manager@baselinearena.in" }
```

**Response `200`:**
```json
{
  "success": true,
  "message": "If that email belongs to an eligible admin account, a reset link will be sent.",
  "data": {}
}
```

---

### `POST /auth/admin/reset-password`

*Public (reset token acts as credential).* Sets a new password using a valid reset token.

**Body:**
```json
{
  "token": "<raw-reset-token-from-email>",
  "password": "NewSecurePass1!",
  "password_confirm": "NewSecurePass1!"
}
```

**Response `200`:**
```json
{
  "success": true,
  "message": "Password reset",
  "data": { "next_step": "admin_login" }
}
```

The one-hour token is consumed atomically with password replacement, lockout and forced-change clearance, and session and refresh-token revocation. Errors include `400 INVALID_RESET_TOKEN`, `400 PASSWORD_MISMATCH`, `400 PASSWORD_TOO_WEAK`, and `400 PASSWORD_UNCHANGED`.

---

### `POST /auth/admin/change-password`

*Protected (JWT + admin session).* Allows a logged-in admin user to change their own password. Required when `next_step = "force_password_change"`.

**Body:**
```json
{
  "current_password": "OldPass123!",
  "new_password": "NewPass456!",
  "new_password_confirm": "NewPass456!"
}
```

**Response `200`:** Same session response and refresh cookie as admin login, with `next_step: "admin_dashboard"`. The transaction clears `force_password_change`, revokes prior sessions and lifecycle tokens, and persists the replacement session.

**Errors:** `400 INVALID_CURRENT_PASSWORD`, `400 PASSWORD_MISMATCH`, `400 PASSWORD_TOO_WEAK`, `400 PASSWORD_UNCHANGED`, `401`, `403 ADMIN_SESSION_REQUIRED`, and `429`.

---

### `POST /auth/logout`

*Refresh-cookie authenticated.* Revokes the current auth session and active refresh token. The response clears the refresh cookie. Missing or already-revoked refresh tokens are treated idempotently.

**Response `200`:**
```json
{
  "success": true,
  "message": "Logged out",
  "data": { "logged_out": true }
}
```

---

### `POST /auth/refresh`

*Refresh-cookie authenticated.* Rotates the current refresh token, returns a new access token, and sets the next refresh-token cookie. Reuse of a revoked refresh token revokes the session and returns `401`. Concurrent requests inside a grace window (10 seconds) of a normally rotated token return a new access token without rotating the refresh token or writing cookies.

**Response `200`:**
```json
{
  "success": true,
  "message": "Session refreshed",
  "data": {
    "access_token": "<jwt>",
    "expires_in": 3600,
    "user": {
      "id": "<uuid>",
      "phone": "+919876543210",
      "name": "Arjun Mehta",
      "is_new_user": false,
      "onboarding_complete": true,
      "role": "customer",
      "permissions": ["view_own_bookings"]
    }
  }
}
```

---

### `POST /auth/logout-all`

*Protected.* Revokes every active session for the authenticated user.

**Response `200`:**
```json
{
  "success": true,
  "message": "All sessions logged out",
  "data": { "logged_out_all": true }
}
```

---

## 4. User Endpoints

### `GET /users/me`

*Protected (JWT only; does NOT require onboarding complete).* Returns the authenticated user's full profile. The frontend calls this on app load to determine auth state and onboarding state without re-running OTP.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": "<uuid>",
    "phone": "+919876543210",
    "name": "Arjun Mehta",
    "onboarding_complete": true,
    "role": "customer",
    "venue_roles": [
      { "venue_id": "<uuid>", "venue_name": "Besa, Nagpur", "role": "customer" }
    ],
    "permissions": ["view_own_bookings"]
  }
}
```

`onboarding_complete` is computed from the current onboarding completion timestamp. Protected onboarding routes also require a non-null profile name. `role` is the effective role summary for the session. Each admin `venue_roles` entry includes the assignment's `permissions` for that venue. Customer OTP responses show an empty `venue_roles` array and the default customer permissions.

**If `name` is `null`** (OTP verified but onboarding not finished):
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": "<uuid>",
    "phone": "+919876543210",
    "name": null,
    "onboarding_complete": false,
    "role": "customer",
    "venue_roles": [],
    "permissions": ["view_own_bookings"]
  }
}
```

The frontend uses this response on app load to decide whether to show the name collection screen before any booking action.

---

### `PATCH /users/me`

*Protected (JWT + onboarding complete).* Update the authenticated customer's name after onboarding. The endpoint is owner-scoped by the JWT subject; it never accepts a user ID. For initial name collection during onboarding, use `POST /auth/onboarding` instead.

**Body:**
```json
{ "name": "Arjun Mehta" }
```

Only `name` is accepted. Leading/trailing whitespace is trimmed, runs of whitespace are collapsed to one space, and the normalized value must contain 2–100 characters.

**Response `200`:** Updated canonical user profile, including the `role`, `venue_roles`, and `permissions` fields used by the frontend session boundary.

**Errors:**
- `400` — missing, invalid, overlong, or unsupported profile fields.
- `401` — missing or invalid JWT.
- `403` (`ONBOARDING_INCOMPLETE`) — the customer must complete onboarding before editing the profile.

---

### `GET /users/me/overview`

*Protected, onboarding required.* The authenticated customer receives `upcoming_count`, `completed_count`, `pending_reward_count` (unexpired), `wallet_balance`, up to four booking summaries each in `upcoming_bookings` and `recent_bookings` (newest created first), and up to two unexpired online payment holds in `active_holds`.

### `GET /users/me/active-holds`

*Protected, onboarding required.* Returns the same owner-scoped holds as the overview array, soonest expiry first. Each hold includes `id`, `expires_at`, `venue` (`id`, `slug`, `name`), `court_names`, `slot_date`, `session_start_time`, and `session_end_time`. Use the booking detail and payment initiation endpoints to open and continue the selected hold.

---

### `GET /users/me/bookings`

*Protected; onboarding required.* Returns a page of bookings for the authenticated user, ordered by reservation date and session start time descending, then booking ID ascending.

**Query params:** Optional `status` (`pending_payment`, `confirmed`, `completed`, `expired`, `cancelled`, `walk_in`), `page` (positive safe integer, default 1), and `limit` (1–100, default 20). When supplied, `status` filters both the returned bookings and the total.

Optional `group` intersects with `status` before pagination. `upcoming` returns confirmed and walk-in sessions ending after the current instant in venue time, earliest start first. `past` includes completed sessions and elapsed confirmed or walk-in sessions, latest start first. `cancelled` restricts results to cancellations. Omit the group for all statuses. Each summary carries a nullable `pending_reward_id` for an unexpired pending reward.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": [
      {
        "id": "<uuid>",
        "court_names": ["Court 1", "Court 2"],
        "venue": { "id": "<uuid>", "name": "Besa, Nagpur", "slug": "besa-nagpur" },
        "slot_date": "2025-05-17",
        "session_start_time": "09:00",
        "session_end_time": "10:00",
        "status": "confirmed",
        "total_amount": 590.00,
        "has_review": false,
        "pending_reward_id": null
      }
  ],
  "meta": {
    "pagination": { "page": 1, "limit": 20, "total": 1 }
  }
}
```

`meta.pagination` provides the requested `page`, `limit`, and matching `total`. An out-of-range page returns `200` with an empty `data` array and the same pagination metadata. Each page and its matching total share one repeatable-read snapshot. Booking history uses offset pagination; concurrent booking or status changes can alter the collection between requests.

**Errors:** `400` for invalid query parameters, `401` for missing or invalid authentication, and `403` for incomplete onboarding (`ONBOARDING_INCOMPLETE`) or a required administrative password change (`FORCE_PASSWORD_CHANGE_REQUIRED`).

---

### `GET /users/me/wallet`

*Protected, onboarding required.* Returns the current balance only.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "balance": 500.00
  }
}
```

### `GET /users/me/wallet/transactions`

*Protected, onboarding required.* Returns the authenticated customer's ledger, newest first. Optional `type` is `credit_issued` or `credit_redeemed`. Use `page` (1–10000000, default 1) and `limit` (1–100, default 20). The total respects the selected type.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": [
      {
        "id": "<uuid>",
        "type": "credit_issued",
        "amount": 500.00,
        "balance_after": 500.00,
        "reason": "Force majeure cancellation — Court 1",
        "created_at": "2025-05-10T14:30:00Z"
      }
  ],
  "meta": { "pagination": { "page": 1, "limit": 20, "total": 1 } }
}
```

---

## 5. Venue & Court Endpoints

### `GET /venues/slug/:slug`

*Public.* Returns venue details by its URL-friendly slug.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": "<uuid>",
    "name": "Besa, Nagpur",
    "slug": "besa-nagpur",
    "address": "Baseline Arena, Plot No. 78, Sanskriti Society, Behind Puma Outlet, Besa–Manish Nagar Road, Nagpur",
    "city": "Nagpur",
    "timezone": "Asia/Kolkata",
    "advance_booking_days": 7,
    "rollover_time": "08:00",
    "phone": "+91 99704 09410",
    "courts": [
      { "id": "<uuid>", "name": "Court 1", "environment": "Indoor", "status": "active" },
      { "id": "<uuid>", "name": "Court 2", "environment": "Indoor", "status": "active" }
    ]
  }
}
```

---

### `GET /venues/:venueId`

*Public.* Returns venue details.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": "<uuid>",
    "name": "Besa, Nagpur",
    "address": "Baseline Arena, Plot No. 78, Sanskriti Society, Behind Puma Outlet, Besa–Manish Nagar Road, Nagpur",
    "city": "Nagpur",
    "timezone": "Asia/Kolkata",
    "advance_booking_days": 7,
    "rollover_time": "08:00",
    "phone": "+91 99704 09410",
    "courts": [
      { "id": "<uuid>", "name": "Court 1", "environment": "Indoor", "status": "active" },
      { "id": "<uuid>", "name": "Court 2", "environment": "Indoor", "status": "active" }
    ]
  }
}
```

---

## 6. Scheduling & Availability Endpoints

### `GET /venues/:venueId/availability`

*Public.* Returns the venue closure flag, effective schedule, and generated slot states for the active courts on a given date. The frontend uses this to render the per-court slot grids. Users can select multiple courts and multiple consecutive available slots from this response — the selection is accumulated client-side and submitted as a batch to `/bookings/hold`.

**Query params:** `date` (YYYY-MM-DD, required).

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "date": "2025-05-17",
    "booking_window": { "today": "2025-05-17", "last_bookable_date": "2025-05-23" },
    "venue_closed": false,
    "courts": [
      {
        "court_id": "<uuid>",
        "court_name": "Court 1",
        "environment": "indoor",
        "slot_duration_mins": 60,
        "schedule": {
          "status": "modified_hours",
          "effective_hours": { "open_time": "08:00", "close_time": "12:00" },
          "unavailable_reason": null
        },
        "slots": [
          { "start_time": "08:00", "end_time": "09:00", "status": "available", "unit_price": 500.00 },
          { "start_time": "09:00", "end_time": "10:00", "status": "booked" },
          { "start_time": "10:00", "end_time": "11:00", "status": "available", "unit_price": 600.00 },
          { "start_time": "11:00", "end_time": "12:00", "status": "available", "unit_price": 600.00 }
        ]
      },
      {
        "court_id": "<uuid>",
        "court_name": "Court 2",
        "environment": "indoor",
        "slot_duration_mins": 60,
        "schedule": {
          "status": "regular",
          "effective_hours": { "open_time": "08:00", "close_time": "12:00" },
          "unavailable_reason": null
        },
        "slots": [
          { "start_time": "08:00", "end_time": "09:00", "status": "available", "unit_price": 550.00 },
          { "start_time": "09:00", "end_time": "10:00", "status": "available", "unit_price": 660.00 },
          { "start_time": "10:00", "end_time": "11:00", "status": "pending" },
          { "start_time": "11:00", "end_time": "12:00", "status": "available", "unit_price": 660.00 }
        ]
      }
    ]
  }
}
```

**`unit_price`** is the per-slot price for that specific court at that time (base + modifiers), pre-calculated. Only present when `status = 'available'`. The frontend uses these to show live price totals as selections are made, while `/bookings/price-preview` provides the authoritative server-side total before holding.

**`status` values:** `available`, `booked` (confirmed/walk-in), `pending` (locked by another user's 10-minute hold), `blocked` (timed Date Exception), `past` (slots whose start time has already passed for the same day).

**Schedule status**

| `schedule.status` | Meaning | `effective_hours` | `unavailable_reason` |
|---|---|---|---|
| `regular` | Weekly operating hours apply | Venue-local opening and closing times | `null` |
| `modified_hours` | A date exception supplies an effective window that fits a complete slot | Venue-local opening and closing times | `null` |
| `closed` | A venue-wide or court-specific full-day closure applies | `null` | `null` |
| `unavailable` | No usable schedule exists or the effective window cannot fit a complete slot | `null` or the short effective window | `no_usable_schedule` or `window_too_short` |

**Notes:**
- Only dates within the advance booking window are returned with slot data.
- Each court includes `slot_duration_mins`. Use the actual unit intervals to validate a contiguous selection with matching grids across courts.
- `booking_window` provides `today` and `last_bookable_date` in the venue's timezone.
- `venue_closed` is true for a full-day venue-wide closure, which takes precedence over court overrides.
- Closed and unavailable courts have empty slot arrays. Timed exceptions use the slot-level `blocked` status for overlapping generated slots. Public availability omits internal exception notes and records.

---

## 7. Booking Endpoints

### `POST /bookings/price-preview`

*Public with optional bearer authentication when supplying a coupon.* Returns a full price breakdown without creating a record or lock. With a valid customer session, the API checks the account’s per-phone limit. A guest coupon quote returns `coupon_check_pending: true` with positive provisional savings. Both modes check coupon validity and total capacity. A failed check returns `400 COUPON_INVALID` or `400 COUPON_LIMIT_REACHED`.

**Body:**
```json
{
  "venue_id": "<uuid>",
  "court_ids": ["<uuid1>", "<uuid2>"],
  "slot_date": "2025-05-17",
  "slot_start_times": ["09:00", "10:00", "11:00"],
  "coupon_code": "FIRST10"
}
```
*Note: `coupon_code` is optional.*

**Response `200`:**
```json
{
  "success": true,
  "message": "Price preview calculated",
  "data": {
    "court_count": 2,
    "slot_count": 3,
    "slot_unit_count": 6,
    "session_start_time": "09:00",
    "session_end_time": "12:00",
    "session_duration_mins": 180,
    "price_breakdown": {
      "units": [
        { "court_id": "<uuid1>", "court_name": "Court 1", "slot_start_time": "09:00", "slot_end_time": "10:00", "unit_price": 600.00 },
        { "court_id": "<uuid1>", "court_name": "Court 1", "slot_start_time": "10:00", "slot_end_time": "11:00", "unit_price": 600.00 },
        { "court_id": "<uuid1>", "court_name": "Court 1", "slot_start_time": "11:00", "slot_end_time": "12:00", "unit_price": 600.00 },
        { "court_id": "<uuid2>", "court_name": "Court 2", "slot_start_time": "09:00", "slot_end_time": "10:00", "unit_price": 660.00 },
        { "court_id": "<uuid2>", "court_name": "Court 2", "slot_start_time": "10:00", "slot_end_time": "11:00", "unit_price": 660.00 },
        { "court_id": "<uuid2>", "court_name": "Court 2", "slot_start_time": "11:00", "slot_end_time": "12:00", "unit_price": 660.00 }
      ],
      "subtotal": 3780.00,
      "coupon_discount": 0.00,
      "tax": 0.00,
      "total": 3780.00
    }
  }
}
```

**Errors:** `400` if slots are non-consecutive, court_ids are invalid, or the date is outside the booking window.

---

### `POST /bookings/hold`

Clients may send UUID `Idempotency-Key` to replay an identical customer hold request. The same key with a different selection returns 409.

*Protected (requires JWT + onboarding complete via `requireOnboarding` middleware).* Validates the full selection and attempts to lock all N×M slot units atomically. All-or-nothing — if any single slot unit is taken the entire request fails. The `user_id` is taken from the JWT; no `session_id` is required.

**Body:**
```json
{
  "venue_id": "<uuid>",
  "court_ids": ["<uuid1>", "<uuid2>"],
  "slot_date": "2025-05-17",
  "slot_start_times": ["09:00", "10:00", "11:00"],
  "coupon_code": "FIRST10"
}
```
*Note: `coupon_code` is optional.*

**Pre-lock validation (before any database write):**
- All `court_ids` belong to the venue and are `status = 'active'`.
- `slot_start_times` must resolve to the same consecutive intervals on every selected court.
- Each slot exists in the generated slot array for that date.
- Velocity check: session/phone holds fewer than 2 pending bookings.

**Response `201` — All units successfully locked:**
```json
{
  "success": true,
  "message": "Booking hold created",
  "data": {
    "booking_id": "<uuid>",
    "status": "pending_payment",
    "expires_at": "2025-05-17T04:19:00Z",
    "court_count": 2,
    "slot_unit_count": 6,
    "session_start_time": "09:00",
    "session_end_time": "12:00",
    "session_duration_mins": 180,
    "price_quote": {
      "units": [
        { "court_id": "<uuid1>", "court_name": "Court 1", "slot_start_time": "09:00", "slot_end_time": "10:00", "unit_price": 600.00 },
        { "court_id": "<uuid2>", "court_name": "Court 2", "slot_start_time": "09:00", "slot_end_time": "10:00", "unit_price": 660.00 }
      ],
      "subtotal": 3780.00,
      "coupon_discount": 0.00,
      "tax": 0.00,
      "total": 3780.00
    }
  }
}
```

**Response `409` — One or more units unavailable:**
```json
{
  "error": {
    "code": "SLOTS_UNAVAILABLE",
    "message": "Some of your selected slots were just taken.",
    "details": [
      { "court_id": "<uuid>", "court_name": "Court 2", "slot_start_time": "10:00" },
      { "court_id": "<uuid>", "court_name": "Court 2", "slot_start_time": "11:00" }
    ]
  }
}
```

**Errors:**
- `400 Bad Request` — non-consecutive slots, invalid court_ids, slot outside the booking window, or slot in the past (code `SLOT_IN_PAST`).
- `409 Conflict` — one or more slot units are taken (see above).
- `429 Too Many Requests` — velocity check: 2 pending bookings already held (code `HOLD_LIMIT_EXCEEDED`).

---

### `GET /bookings/:bookingId`

*Protected.* Returns full booking details to the owner. `access_pin` contains the four-digit display PIN while a new online booking is confirmed and is null otherwise. The payment summary includes a failed-attempt indicator and refund status where applicable.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": "<uuid>",
    "user_id": "<uuid>",
    "status": "pending_payment",
    "court_names": ["Court 1", "Court 2"],
    "venue": {
      "id": "<uuid>",
      "name": "Besa, Nagpur",
      "slug": "besa-nagpur",
      "address": "Baseline Arena, Plot No. 78, Sanskriti Society, Behind Puma Outlet, Besa–Manish Nagar Road, Nagpur",
      "city": "Nagpur",
      "timezone": "Asia/Kolkata",
      "currency": "INR",
      "phone": "+91 99704 09410",
      "secondary_phone": null,
      "email": "manager@baselinearena.in"
    },
    "slot_date": "2025-05-17",
    "session_start_time": "09:00",
    "session_end_time": "12:00",
    "session_duration_mins": 180,
    "court_count": 2,
    "slot_unit_count": 6,
    "total_amount": 3780.00,
    "credits_applied": 0.00,
    "expires_at": "2025-05-17T04:29:00Z",
    "access_pin": null,
    "waiver_accepted": false,
    "waiver_accepted_at": null,
    "slots": [
      {
        "id": "<uuid>",
        "court": { "id": "<uuid1>", "name": "Court 1" },
        "slot_date": "2025-05-17",
        "slot_start_time": "09:00",
        "slot_end_time": "10:00",
        "status": "pending_payment",
        "unit_price": 600.00
      }
    ],
    "payments": []
  }
}
```

---

### `POST /bookings/:bookingId/waiver`

*Protected.* Records waiver acceptance. Both fields must be true to proceed to payment.

**Body:**
```json
{
  "time_acknowledged": true,
  "policy_accepted": true
}
```

**Response `200`:**
```json
{
  "success": true,
  "message": "Waiver accepted",
  "data": {
    "waiver_accepted": true,
    "waiver_accepted_at": "2025-05-17T04:12:44Z"
  }
}
```

---

### `POST /bookings/:bookingId/initiate-payment`

*Protected, onboarded booking owner.* Requires an active hold and accepted waiver. Accepts `use_wallet_credits` (boolean, default false). The amount and currency come from the held booking and wallet.

- **200** returns `type` of `wallet_only`, `already_confirmed`, or `razorpay`. Razorpay responses include `payment_id` (local UUID), `booking_id`, `razorpay_order_id`, `key_id`, `amount_minor` (paise), `currency`, and `expires_at`.
- **202** returns `order_pending` or `payment_pending` with the booking and payment references so the customer can recover the attempt.
- **400** `COUPON_INVALID` or `COUPON_LIMIT_REACHED`. **404** booking unavailable to the caller. **409** incompatible state. **410** hold expired. **422** waiver or minimum amount invalid. **503** checkout creation unavailable.

---

## 8. Payment & Refund Endpoints

### `POST /payments/:paymentId/verify`

*Protected, onboarded payment owner.* Accepts `razorpay_order_id`, `razorpay_payment_id`, and `razorpay_signature`. Verifies the signature and applies the authoritative capture if available. Returns 200 for a recorded capture, 202 while pending, 400 for an invalid signature or terminal coupon rejection, and 404 for an unknown or non-owned reference. A capture rejected for coupon eligibility enters refund processing. The owner’s booking and payment status responses include `coupon_rejection_code` when applicable.

### `GET /payments/:paymentId`

*Protected, onboarded payment owner.* A read-only status snapshot keyed by local UUID. Returns `payment_id`, `booking_id`, `booking_status`, `payment_status`, `last_attempt_failed`, `currency`, `amount_minor`, and a minimal `refunds` list. Payment states are `order_pending`, `initiated`, `success`, and `failed`. Refund states are `queued`, `pending`, `processed`, and `failed`.

### `POST /payments/webhooks/razorpay`

*Provider-signed.* Validates the raw request using `X-Razorpay-Signature` and stores supported events under `X-Razorpay-Event-Id` before sending 204. Supports `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, and `refund.failed`. Invalid signatures receive 401. A database failure allows redelivery.

### `POST /admin/venues/:venueId/payments/:paymentId/refunds`

*Venue-scoped admin-password session with `issue_credits`.* For an unapplied Razorpay capture associated with an expired or cancelled booking. Requires UUID `Idempotency-Key` and a `reason`. Optional `amount_minor` is an integer in paise. Returns 202 for a queued request and 200 for a matching replay. Rejects applied captures, ineligible payments, overlapping refunds, and mismatched replays with 409. An out-of-range amount receives 422.

### `GET /admin/venues/:venueId/payments/:paymentId/refunds/:refundId`

*Same venue scope and permission.* Returns the local refund ID, local payment ID, status, amount in paise, and the Razorpay refund ID once assigned.

---

## 9. Review Endpoints

Reviews are a first-class, self-contained domain. Every endpoint is namespaced under `/reviews`; the booking and admin domains do not own or expose review routes. A review is anchored 1:1 to a **completed** booking (`bookings.status = 'completed'`) via a unique `booking_id`, while its public value (ratings, summaries) is aggregated at the venue level.

### `POST /reviews`

*Protected (onboarded user).* Submits a review for one of the caller's completed bookings.

Rejected when the booking is not found or not owned by the caller (`404`), is not yet completed (`400`, `BOOKING_NOT_COMPLETED`), or already has a review (`409`, `DUPLICATE_REVIEW`).

**Body (`application/json`):**

| Field | Type | Required |
|---|---|---|
| `booking_id` | UUID | Yes |
| `rating` | Integer (1–5) | Yes |
| `comment` | String (≤ 1000) | No |

> Photo uploads (`photo_url`) are reserved in the schema and will be enabled when Cloudflare R2 integration lands.

**Response `201`:**
```json
{
  "success": true,
  "message": "Review submitted",
  "data": {
    "id": "<uuid>",
    "booking_id": "<uuid>",
    "venue_id": "<uuid>",
    "rating": 4,
    "comment": "Great court, fast surface.",
    "photo_url": null,
    "is_published": true,
    "created_at": "<timestamp>"
  }
}
```

---

### `GET /reviews?venue_id=<uuid>`

*Public.* Returns published reviews for a venue, newest first, with an aggregate rating summary. Used by venue-facing pages.

**Query params:** `venue_id` (UUID, required), `limit` (default 10, max 50), `page` (default 1).

**Response `200`:**
```json
{
  "success": true,
  "message": "Reviews retrieved",
  "data": [
    {
      "id": "<uuid>",
      "booking_id": "<uuid>",
      "venue_id": "<uuid>",
      "rating": 4,
      "comment": "Great court, fast surface.",
      "photo_url": null,
      "is_published": true,
      "created_at": "<timestamp>",
      "user": {
        "id": "<uuid>",
        "name": "Arjun Mehta"
      }
    }
  ],
  "meta": {
    "pagination": { "page": 1, "limit": 10, "total": 24, "total_pages": 3 },
    "summary": { "average_rating": 4.6, "total_reviews": 24 }
  }
}
```

---

### `GET /reviews/me?booking_id=<uuid>`

*Protected (onboarded user).* Returns the authenticated user's own review for a booking, or `404` if none exists. Lets the booking owner check whether they have already reviewed a session.

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": {
    "id": "<uuid>",
    "booking_id": "<uuid>",
    "venue_id": "<uuid>",
    "rating": 4,
    "comment": "Great court, fast surface.",
    "photo_url": null,
    "is_published": true,
    "created_at": "<timestamp>"
  }
}
```

---

### `GET /reviews/moderation?venue_id=<uuid>`

*Protected.* Requires the `manage_bookings` permission on the target venue. Returns **all** reviews for the venue (published and unpublished), enriched with the reviewer's phone and booking session details for moderation.

**Query params:** `venue_id` (UUID, required), `limit` (default 20, max 50), `page` (default 1), `is_published` (boolean, optional filter).

**Response `200`:**
```json
{
  "success": true,
  "message": "Reviews retrieved",
  "data": [
    {
      "id": "<uuid>",
      "booking_id": "<uuid>",
      "venue_id": "<uuid>",
      "rating": 4,
      "comment": "Great court, fast surface.",
      "photo_url": null,
      "is_published": true,
      "created_at": "<timestamp>",
      "user": {
        "id": "<uuid>",
        "name": "Arjun Mehta",
        "phone": "+919876543210"
      },
      "booking": {
        "id": "<uuid>",
        "slot_date": "2025-05-17T00:00:00.000Z",
        "session_start_time": "2025-05-17T09:00:00.000Z",
        "session_end_time": "2025-05-17T12:00:00.000Z"
      }
    }
  ],
  "meta": {
    "pagination": { "page": 1, "limit": 20, "total": 24, "total_pages": 2 }
  }
}
```

---

### `PATCH /reviews/:reviewId`

*Protected.* Publishes or unpublishes a review. Authorization is enforced in the service layer against the review's own `venue_id` (the caller must hold `manage_bookings` for that venue); callers without access receive `404` to avoid leaking review existence.

**Body (`application/json`):** `{ "is_published": false }`

**Response `200`:**
```json
{
  "success": true,
  "message": "Review updated",
  "data": {
    "id": "<uuid>",
    "booking_id": "<uuid>",
    "venue_id": "<uuid>",
    "rating": 4,
    "comment": "Great court, fast surface.",
    "photo_url": null,
    "is_published": false,
    "created_at": "<timestamp>"
  }
}
```

---

## 10. Admin Endpoints

> [!WARNING]
> **Implementation status** Schedule, booking and overview operations below are implemented. The other tables in this section describe target contracts unless marked implemented.

Admin operations require a valid JWT from an active admin password session. The permission is resolved for the path venue through `venue_user_roles` → `roles` → `role_permissions` at request time. A resource ID must also belong to that venue.

### Schedule Management

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/schedules` | `edit_schedule` | List active and inactive court templates with venue calendar metadata |
| `POST` | `/admin/venues/:venueId/schedules` | `edit_schedule` | Create a standard schedule and return it with `201` |
| `PATCH` | `/admin/venues/:venueId/schedules/:id` | `edit_schedule` | Update weekdays, hours, duration, or activation and return the template with `200` |
| `GET` | `/admin/venues/:venueId/exceptions` | `edit_schedule` | List date exceptions with pagination |
| `POST` | `/admin/venues/:venueId/exceptions` | `edit_schedule` | Create a date exception and return it with `201` |
| `PATCH` | `/admin/venues/:venueId/exceptions/:id` | `edit_schedule` | Update a date exception and return it with `200` |
| `DELETE` | `/admin/venues/:venueId/exceptions/:id` | `edit_schedule` | Remove an exception and return `204` |

Schedule creation requires `court_id`, `day_of_week` (unique integers, Sunday = 0), `open_time`, `close_time`, and `slot_duration_mins` (30, 60, 90, or 120). `is_active` defaults to true. PATCH accepts any of these fields except `court_id`. Only one active template may cover a court on a given weekday.

An exception has `exception_date`, `exception_type` (`closed`, `modified_hours`, or `blocked`), optional `court_id` (null for all courts), and optional `reason` up to 500 characters. Modified hours and timed closures require `open_time` and `close_time` in increasing 24-hour `HH:mm` order. Omit both times for a full-day closure. Exception writes apply to today and later in the venue's timezone. List filters are `from`, `to`, `court_id`, `page`, and `limit`.

Modified hours must fit at least one full slot. Court-specific writes use the selected court's duration for the weekday. Venue-wide writes evaluate active courts governed by the proposed window independently, respecting court-specific overrides. Without a matching weekly template, modified hours use a 60-minute slot. A window that fits none of the affected courts returns `400 INVALID_MODIFIED_HOURS`. A successful venue-wide write includes `courts_without_full_slot` entries with `court_id` and `slot_duration_mins` when some affected courts cannot fit a full slot.

The reason is an internal operator note. Send null to clear it. The audit event records the applicable date, court scope, exception type, and times before and after the write where available. Public availability and audit metadata omit the note.

The date filters are inclusive. `court_id` matches exceptions explicitly assigned to that court. Omit it to include every court and venue-wide exceptions. `page` defaults to 1 and `limit` defaults to 20 (maximum 100). The API lists all dates when both date filters are omitted. The `/admin/schedule` page defaults From to venue-local today. All dates clears the date range and preserves the court and page size.

The list returns an array in `data` and page information in `meta.pagination`. Create and update return one exception in `data`. Each record includes `id`, `updated_at` and the exception fields, with null times for a full-day closure. A second hours override or an overlapping timed closure for the same date and scope returns `409 EXCEPTION_OVERLAP`.

Writes that newly displace a customer booking or unexpired hold return `409 CALENDAR_BOOKING_CONFLICT` with the affected booking and interval. An absent item at an authorized venue returns `404`. The earlier draft's flat item URLs have been replaced by the scoped item paths in this table.

### Court Management

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/courts` | `manage_courts` | List all non-deleted courts in display order, including active and offline courts |
| `PATCH` | `/admin/venues/:venueId/courts/:courtId` | `manage_courts` | Update court metadata or operational status and return the updated court with `200` |

Both routes require an unrestricted admin-password session with the venue permission. The GET response `data` is an array of court objects with `id`, `name`, `surface_type`, `environment`, `description`, `cover_image_url`, `status`, `display_order` and `updated_at`. PATCH returns one object of the same shape.

PATCH requires `expected_updated_at` (the previous `updated_at` UTC ISO timestamp with milliseconds) and at least one editable field from `name` (trimmed, 1–100 characters), `surface_type` (trimmed, 1–50 characters or null), or `status` (`active`, `offline`). Other fields are rejected. Equivalent retries return the current record. Stale conflicting writes return `409 COURT_UPDATE_CONFLICT`. Duplicate court names are accepted. Images and environment are read-only in this workflow.

```json
{
  "status": "offline",
  "expected_updated_at": "2026-12-19T08:30:00.000Z"
}
```

Offline courts cannot accept new holds or walk-ins until explicitly reactivated. Use Date Exceptions for date-specific interruptions. A transition to `offline` returns `409 COURT_BOOKING_CONFLICT` if the court has a confirmed or walk-in session or active hold whose reserved interval has not ended. Error `data` contains `booking_id`, `court_id`, `slot_date`, `start_time` and `end_time`. Completed or cancelled bookings and expired holds do not prevent closure. Reactivation requires a valid base rate and restores eligibility under the existing calendar. A missing or invalid rate returns `409 INVALID_PRICE_CONFIGURATION`. `400`, `401`, `403`, `404` and `503 CALENDAR_BUSY` follow the administrative error conventions.

### Pricing Management

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/base-rates` | `edit_pricing` | List every non-deleted court and its rate status |
| `PUT` | `/admin/venues/:venueId/base-rates/:courtId` | `edit_pricing` | Set the rate with the observed revision or create a missing rate |
| `GET` | `/admin/venues/:venueId/pricing-preview` | `edit_pricing` | Preview one court slot at a venue-local date and time |
| `GET` | `/admin/venues/:venueId/pricing-rules` | `edit_pricing` | List active and inactive rules in evaluation order |
| `POST` | `/admin/venues/:venueId/pricing-rules` | `edit_pricing` | Create a rule and return `201` |
| `PATCH` | `/admin/venues/:venueId/pricing-rules/:id` | `edit_pricing` | Edit, activate, deactivate, or reorder a rule and return `200` |
| `DELETE` | `/admin/venues/:venueId/pricing-rules/:id` | `edit_pricing` | Permanently delete an active or inactive rule and return `204` |
| `GET` | `/admin/venues/:venueId/coupons` | `edit_pricing` | List active and inactive venue-owned coupons |
| `POST` | `/admin/venues/:venueId/coupons` | `edit_pricing` | Create a venue coupon and return `201` |
| `PATCH` | `/admin/venues/:venueId/coupons/:id` | `edit_pricing` | Edit, activate, or deactivate a coupon and return `200` |

All pricing operations require an admin-password session with the permission at the path venue. Rule and coupon lists use `page` and `limit`. A missing item or an item from a different venue returns `404` at an authorized venue. The scoped item paths replace the earlier flat PATCH paths.

Base-rate reads return `court_id`, `court_name`, `court_status`, `environment`, `rate_status`, `amount` and `updated_at` in court display order. The status is `valid`, `missing` or `invalid`. Missing rows have null amount and revision.

Rate writes require a JSON number in `amount` from ₹0.01 through ₹99,999,999.99 with at most two decimals. Supply the last observed UTC millisecond timestamp in `expected_updated_at` for an update (`200`) or explicit null for a missing row (`201`). Stale revisions and concurrent creation return `409 STALE_ADMIN_EDIT`. The venue edit transaction rechecks permission and records `base_price:create` or `base_price:update` with the rate ID, actor, venue, request ID, court ID and previous and new amounts.

The preview takes `court_id`, `slot_date` (YYYY-MM-DD) and `slot_start_time` (HH:mm). It returns these fields, `timezone`, `base_rate`, ordered `adjustments`, `unit_price`, `tax` and `total`. Each adjustment includes ID, name, priority, type, adjustment type and value, plus `start_time` and `end_time` for a time window. The calculation uses current rules without a coupon, availability checks or a hold. Any valid local date and time is accepted, including for offline courts. Missing or invalid rates return `409 INVALID_PRICE_CONFIGURATION`. An unsupported total returns `409 PRICE_OUT_OF_RANGE`. Pricing responses use `Cache-Control: no-store`.

Coupon writes accept `code`, `discount_type`, `discount_value`, `max_uses_total`, `max_uses_per_phone`, `valid_from`, `valid_until`, and `is_active`. Create requires code, type and amount. Codes are normalized to uppercase and are globally unique (`409 DUPLICATE_COUPON`). The total cap and dates allow `null`. The per-phone cap defaults to one. PATCH validates the resulting definition, and activation checks the stored definition. Venue scope is fixed on creation. Platform-wide coupons are provisioned with `npm run promo:create` from `server/`.

Rule writes accept `name`, nullable `court_id`, `rule`, `priority`, and `is_active`. Create requires `name` and `rule`. Priority defaults to zero and `is_active` defaults to true. Send false to save an inactive rule. A supplied `rule` replaces its JSON definition. Priorities are signed small integers, with higher values evaluated first and ties ordered by creation time then ID. The [database specification](01-DATABASE-SCHEMA.md#pricing_rules) documents each payload type.

For deletion, pass the observed revision as `?expected_updated_at=2026-12-27T09:00:00.000Z`. The venue edit transaction rechecks the admin session and permission, verifies ownership and compares the revision. It deletes the rule and writes `pricing_rule:delete` with actor, venue, request ID, rule ID and the previous definition in `metadata.previous`. Audit failure rolls back deletion. Invalid input returns `400`, access failures return `401` or `403`, and a missing or foreign rule returns `404`. A stale revision returns `409 STALE_ADMIN_EDIT`. Refresh the list after an uncertain outcome before confirming again. Deactivation is reversible. Deletion affects new quotes and preserves stored booking and hold amounts.

### Booking Management

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/bookings` | `manage_bookings` | List bookings with `from`, `to`, `status`, `court_id`, `booking_type`, `group`, `page`, and `limit` |
| `GET` | `/admin/venues/:venueId/bookings/availability` | `walk_in_entry` | List slots for `date` and `kind=walk_in` |
| `POST` | `/admin/venues/:venueId/bookings/walk-in/price-preview` | `walk_in_entry` | Quote selected slots using venue pricing, optional `coupon_code` and `player_phone`, and tax |
| `POST` | `/admin/venues/:venueId/bookings/walk-in` | `walk_in_entry` | Record a walk-in, its cash payment, and optional `coupon_code` redemption |
| `POST` | `/admin/venues/:venueId/bookings/:id/cancel` | `manage_bookings` and `issue_credits` | Cancel an upcoming customer booking and issue the settlement as wallet credit |
| `GET` | `/admin/venues/:venueId/overview` | `manage_bookings` | Venue-local overview analytics and today's activity |

The administrative booking list accepts `booking_type` (`online`, `walk_in`). Omit `group` for all bookings. `booked_sessions` covers confirmed, walk-in and completed sessions. `live_holds` selects unexpired pending payments across dates, accepts only the optional `online` type and excludes status filters. `booked_sessions` accepts `confirmed`, `walk_in` and `completed` statuses. A status must match the selected type. Walk-ins accept `walk_in`, `completed` or `cancelled`. Online bookings accept `pending_payment`, `confirmed`, `completed`, `expired` or `cancelled`. Filtered counts and rows share a snapshot. The last available page is returned when the requested page exceeds the result set.

**Walk-in body:**
```json
{
  "court_ids": ["<uuid1>", "<uuid2>"],
  "slot_date": "2025-05-17",
  "slot_start_times": ["09:00", "10:00"],
  "player_name": "Raj Kumar",
  "player_phone": "+919876543210",
  "payment_method": "cash",
  "amount_paid": 2640.00,
  "notes": "Front desk"
}
```

Recording a walk-in commits a `booking:walk_in_created` audit event for the customer alongside the booking and payment. An idempotent replay does not create a second event. Walk-ins use the venue's current day, with a slot in progress eligible if time remains and its interval is free. The selection accepts up to eight courts and twelve identical consecutive time intervals.

To record a walk-in, send a v4 UUID in `Idempotency-Key`. A new write returns `201` and the booking summary. A replay of the equivalent request by the same actor at that venue returns the existing booking with `200`. A changed payload for the same key returns `409 IDEMPOTENCY_KEY_REUSED`. An occupied interval returns `409 SLOT_NOT_AVAILABLE` or `SLOTS_UNAVAILABLE`. Cash received must match the quote in minor units. A mismatch returns `409 CASH_QUOTE_CHANGED` with `expected_amount` and `currency`.

**Cancel body:**
```json
{
  "reason": "Flood — courts unusable"
}
```

Cancellation requires a v4 UUID `Idempotency-Key`, a trimmed nonempty reason of up to 500 characters, and authority to issue credits across the customer's associated venues. The server determines the credit from the recorded settlement, including redeemed wallet funds and deducting processed refunds. Confirmed online and walk-in bookings are eligible strictly before local session start. The parent, slots, positive wallet credit, audit and scheduled notification voiding commit together. Successful cancellation and equivalent replay return `200` with `booking_id`, `status`, `released_slot_count`, `credit_issued`, nullable `wallet_transaction_id`, `currency` and `replay`. A free booking has zero credit and no wallet transaction. Conflicts return `409 INVALID_BOOKING_STATE`, `BOOKING_ALREADY_STARTED`, `CANCELLATION_SETTLEMENT_CONFLICT`, `WALLET_LIMIT_EXCEEDED` or `IDEMPOTENCY_KEY_REUSED`. Automatic customer cancellation notices remain deferred.

Walk-in creation and cancellation take the shared venue calendar lock and follow the standard `400`, `401`, `403`, `404` and `503 CALENDAR_BUSY` conventions.

The administrative booking list includes venue currency, UTC `session_start_at` and `session_end_at`, and nullable `cancellation_credit` (present as a number only when the booking, settlement and credit authority are eligible).

**Overview response:** `200` with `venue` (id, name, timezone, currency), venue-local `date`, `as_of` UTC timestamp, `stats` (`revenue_today`, nullable `utilization` percent, `pending_holds`, `active_courts`, `booking_count`, `capacity_court_minutes`, `reserved_court_minutes`), `courts`, `court_grid` and `bookings` using administrative booking summaries. The grid includes `available`, `past`, `pending`, `blocked` and `booked`. Revenue is the venue-local capture cohort plus cash minus associated processed refunds. Pending holds include all unexpired venue holds. Utilization and booking count include confirmed, walk-in and completed customer reservations. Full closures and timed Date Exceptions reduce operating capacity. A missing or inactive venue returns `404`; ambiguous calendar configuration returns `409 INVALID_CALENDAR_CONFIGURATION`. See [Business Logic §10.3](../product/02-BUSINESS-LOGIC.md#103-basic-admin-reporting-launch).

### User Management

Implemented under `/admin/venues/:venueId`. The `:id` is the global user UUID. An unrestricted admin-password session and the listed database permission are required. Customer lookup matches a normalized phone exactly and requires booking history at the venue. Booking/reward reads are scoped to that venue; global wallet and phone operations require authority across all associated venues.

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/users?phone=` | `manage_bookings` | Exact normalized phone lookup |
| `GET` | `/admin/venues/:venueId/users/:id/bookings` | `manage_bookings` | Paginated venue booking history (`status`, `page`, `limit`) |
| `GET` | `/admin/venues/:venueId/users/:id/wallet` | `issue_credits` | Paginated global wallet ledger; `meta.balance`, `meta.currency` |
| `POST` | `/admin/venues/:venueId/users/:id/credits` | `issue_credits` | Issue a positive INR credit |
| `GET` | `/admin/venues/:venueId/users/:id/rewards` | `manage_bookings` | Paginated venue reward instance history |
| `POST` | `/admin/venues/:venueId/users/:id/phone-verification` | `manage_courts` | Send a replacement phone verification code (202) |
| `PATCH` | `/admin/venues/:venueId/users/:id/phone` | `manage_courts` | Verify challenge and update unique phone |

Credit body `{ "amount": 250.00, "reason": "Service adjustment", "booking_id": "<optional UUID>" }` requires a v4 UUID `Idempotency-Key`. Creation returns `201`, equivalent replay `200`, and conflicting reuse `409 IDEMPOTENCY_KEY_REUSED`. The amount must be positive, at most two decimal places, with a resulting balance within `NUMERIC(10,2)`. Ledger and notification are written with the audit record in one transaction.

Replacement phone verification accepts `{ "phone": "+919876543210" }` and returns `challenge_id` and `expires_at`. PATCH accepts `{ "phone": "+919876543210", "challenge_id": "<UUID>", "otp": "<six digits>" }`. The challenge binds the actor, customer, venue and number, expires according to OTP TTL, and enforces attempt and resend limits. Duplicate phones return `409 PHONE_ALREADY_EXISTS`; invalid or expired challenges return `400 INVALID_PHONE_VERIFICATION`.

### Admin Account Management

Invitation and resend use [`POST /auth/admin/invitations`](#post-authadmininvitations) in Section 3. Account management uses venue-qualified paths (ADR-016). An unrestricted admin-password session and `manage_courts` or venue Super Admin authority are required. Account `:id` is the global user UUID.

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/accounts` | `manage_courts` | Paginated directory (`role`, `status`, `page`, `limit`) |
| `PATCH` | `/admin/venues/:venueId/accounts/:id` | `manage_courts` | Update name, email or venue role |
| `POST` | `/admin/venues/:venueId/accounts/:id/suspend` | `manage_courts` | Suspend account and revoke admin-password sessions; requires `reason` |
| `POST` | `/admin/venues/:venueId/accounts/:id/activate` | `manage_courts` | Reactivate suspended account |
| `POST` | `/admin/venues/:venueId/accounts/:id/force-password-reset` | `manage_courts` | Sets `force_password_change`, revokes sessions and queues reset email (202) |
| `POST` | `/admin/venues/:venueId/accounts/:id/unlock` | `manage_courts` | Clear lockout early |
| `DELETE` | `/admin/venues/:venueId/accounts/:id/invitation/link` | `manage_courts` | Revoke active invitation link (204) |
| `DELETE` | `/admin/venues/:venueId/accounts/:id/invitation` | `manage_courts` | Withdraw pending invitation (204) |

Directory status values are `invited`, `invitation_expired`, `invitation_revoked`, `withdrawn`, `active`, `locked`, and `suspended`. The response also includes role, `locked_until`, `force_password_change`, and invitation expiry/delivery metadata. PATCH accepts any nonempty subset of `name`, `email`, and `role`; suspension requires a reason of up to 500 characters. Global mutations require authority at affected venues, role escalation and changes to Super Admin require Super Admin authority, and the last usable Super Admin is protected. Existing reset requests are replay-safe while a valid link remains. Revoked/withdrawn invitations reopen through explicit `resend: true` by the venue Super Admin. See [OpenAPI](../../server/src/modules/openapi/admin-users.spec.js) for request examples and responses.

### Configuration revisions

For schedules, exceptions, pricing rules, coupons and reward mechanisms, send the last observed `updated_at` as `expected_updated_at` on PATCH with at least one changed field. Use the same field in the query for exception and pricing rule DELETE. The timestamp uses UTC with millisecond precision. A stale write returns `409 STALE_ADMIN_EDIT`. Reload and review the current record. Reward activation dates are optional and a supplied end must follow the start, including on partial edits.

### Reward Engine Management

> [!NOTE]
> **Implementation Status: Built.** The rewards module owns the venue-scoped management routes. See ADR-017.

| Method | Endpoint | Permission | Description |
|---|---|---|---|
| `GET` | `/admin/venues/:venueId/reward-mechanisms` | `edit_pricing` | List all mechanisms (active and inactive) for a venue |
| `POST` | `/admin/venues/:venueId/reward-mechanisms` | `edit_pricing` | Create a new mechanism |
| `PATCH` | `/admin/venues/:venueId/reward-mechanisms/:id` | `edit_pricing` | Edit name, config (prize pool), active state, validity window |
| `GET` | `/admin/venues/:venueId/reward-instances` | `manage_bookings` | List instances with filters (`status`, `mechanism_id`, `voucher_code`, `redeemed`, `search` up to 80 characters, `sort` by `userName` or `expiresAt`, `direction` of `asc` or `desc`, paginated) |
| `POST` | `/admin/venues/:venueId/reward-instances/:id/expiration` | `manage_bookings` | Manually expire an unrevealed instance |
| `POST` | `/admin/venues/:venueId/reward-instances/:id/redemption` | `manage_bookings` | Mark a revealed voucher as redeemed at the venue stall (optional `note` in body) |

**Create mechanism body example (scratch card):**
```json
{
  "name": "Post-Booking Scratch Card",
  "type": "scratch_card",
  "trigger_event": "booking_confirmed",
  "instance_expiry_days": 7,
  "is_active": true,
  "config": {
    "card_theme": "court_green",
    "prizes": [
      { "id": "p1", "label": "Better luck next time!",               "type": "no_prize", "probability": 0.70 },
      { "id": "p2", "label": "Free Iced Coffee at the Baseline Café", "type": "voucher",  "terms": "Show this voucher at the café counter. One per visit.", "validity_days": 14, "probability": 0.20 },
      { "id": "p3", "label": "20% Off Any Snack Combo",              "type": "voucher",  "terms": "Valid on snack combos at the venue stall.", "validity_days": 30, "probability": 0.10 }
    ]
  }
}
```

Prize `probability` values must sum to exactly 1.0 — validated server-side on save. Prize `type` is `no_prize` or `voucher` (external offers such as the venue's F&B stall — rewards never issue wallet credits). Voucher prizes may set `terms` (customer-facing smallprint, max 500 chars) and `validity_days` (redemption window after reveal, default 30).

**Voucher redemption (`POST /admin/venues/:venueId/reward-instances/:id/redemption`):** staff look up the instance by voucher code in the moderation list, then redeem it. First redemption wins; a second attempt returns `409 VOUCHER_ALREADY_REDEEMED`. A voucher past `voucher_valid_until` returns `410 VOUCHER_EXPIRED`.

**Response `200`:**
```json
{
  "instance_id": "<uuid>",
  "voucher_code": "RWD-K7MQ2XWP",
  "redeemed_at": "2026-07-16T12:30:00Z",
  "redemption_note": "Redeemed at café counter"
}
```



## 11. Reward Engine Endpoints

> [!NOTE]
> **Implementation Status: Built** (`server/src/modules/rewards/`). Reward prizes are external offer vouchers — see `docs/specs/01-DATABASE-SCHEMA.md` Domain F.

### `GET /rewards/instances`

*Protected (JWT + onboarding).* Returns a page of reward instances for the authenticated user. The `outcome` and `voucher` fields are **omitted** for `status = 'pending'` instances — only returned after reveal.

**Query params:** `status` (pending, revealed, expired), `booking_id` (UUID scoped to the caller), `page` (1–10000000, default 1), `limit` (1–100, default 20).

**Response `200`:**
```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "id": "<uuid>",
      "mechanism_type": "scratch_card",
      "mechanism_name": "Post-Booking Scratch Card",
      "status": "pending",
      "booking_id": "<uuid>",
      "booking_slot_date": "2026-07-13",
      "card_theme": "court_green",
      "expires_at": "2026-07-24T10:00:00Z",
      "created_at": "2026-07-17T10:00:00Z"
    },
    {
      "id": "<uuid>",
      "mechanism_type": "scratch_card",
      "mechanism_name": "Post-Booking Scratch Card",
      "status": "revealed",
      "booking_id": "<uuid>",
      "booking_slot_date": "2026-07-05",
      "card_theme": "court_green",
      "expires_at": "2026-07-17T09:00:00Z",
      "created_at": "2026-07-10T09:00:00Z",
      "revealed_at": "2026-07-16T15:30:00Z",
      "outcome": {
        "prize_id": "p2",
        "label": "Free Iced Coffee at the Baseline Café",
        "type": "voucher",
        "terms": "Show this voucher at the café counter. One per visit."
      },
      "voucher": {
        "code": "RWD-K7MQ2XWP",
        "valid_until": "2026-07-30T15:30:00Z",
        "redeemed": false
      }
    }
  ],
  "meta": { "pagination": { "page": 1, "limit": 20, "total": 2 } }
}
```

---

### `GET /rewards/instances/:instanceId`

*Protected (JWT + onboarding).* A single owned instance, same serialization rules as the list (outcome hidden while pending). A missing id and someone else's instance both return `404 REWARD_NOT_FOUND` — existence is never leaked.

---

### `POST /rewards/instances/:instanceId/reveal`

*Protected (JWT + onboarding).* Reveals a pending reward instance. Validates ownership, `pending` status, and non-expiry. For a `voucher` prize, a unique voucher code and its redemption window are issued atomically in the same transaction that marks the instance revealed. Returns the outcome for the first time. Concurrent reveals are safe: only one wins the status transition; the other receives `409`.

**Body:** *(none)*

**Response `200` — voucher prize:**
```json
{
  "success": true,
  "message": "Reward revealed",
  "data": {
    "instance_id": "<uuid>",
    "mechanism_type": "scratch_card",
    "status": "revealed",
    "revealed_at": "2026-07-16T11:22:00Z",
    "outcome": {
      "prize_id": "p2",
      "label": "Free Iced Coffee at the Baseline Café",
      "type": "voucher",
      "terms": "Show this voucher at the café counter. One per visit."
    },
    "voucher": {
      "code": "RWD-K7MQ2XWP",
      "valid_until": "2026-07-30T11:22:00Z",
      "redeemed": false
    }
  }
}
```

**Response `200` — no prize:**
```json
{
  "success": true,
  "message": "Reward revealed",
  "data": {
    "instance_id": "<uuid>",
    "mechanism_type": "scratch_card",
    "status": "revealed",
    "revealed_at": "2026-07-16T11:22:00Z",
    "outcome": { "prize_id": "p1", "label": "Better luck next time!", "type": "no_prize" }
  }
}
```

**Errors:**

| Code | HTTP Status | Description |
|---|---|---|
| `REWARD_ALREADY_REVEALED` | 409 | Instance is not in `pending` state (including losing a concurrent-reveal race) |
| `REWARD_EXPIRED` | 410 | Instance expiry has passed (lazily expired even if the sweeper hasn't run) |
| `REWARD_NOT_FOUND` | 404 | Instance does not exist or does not belong to the user |

---

## 12. Notifications API

All notification endpoints require authentication. Access control is enforced per route based on venue permissions (`manage_venues` for settings configuration, `manage_bookings` for outbox dispatch logs).

---

### `GET /admin/venues/:venueId/notification-settings`

The response includes `transport_mode` (`dry_run` or `live`). A sent simulation has provider `dry_run`. A sent WhatsApp message indicates provider acceptance.

Returns the notification toggle configuration for a specific venue.

*Requires authorization (`manage_venues`).*

**Response `200`:**
```json
{
  "success": true,
  "message": "Notification settings",
  "data": {
    "venue_id": "<uuid>",
    "transport_mode": "dry_run",
    "reminders_enabled": false,
    "review_requests_enabled": false,
    "updated_at": "2026-07-28T10:00:00.000Z"
  }
}
```

---

### `PATCH /admin/venues/:venueId/notification-settings`

Upserts notification toggle configuration (`reminders_enabled`, `review_requests_enabled`) for a venue.

*Requires authorization (`manage_venues`).*

**Request body:**
```json
{
  "reminders_enabled": true,
  "review_requests_enabled": true
}
```

**Response `200`:**
```json
{
  "success": true,
  "message": "Notification settings updated",
  "data": {
    "venue_id": "<uuid>",
    "transport_mode": "dry_run",
    "reminders_enabled": true,
    "review_requests_enabled": true,
    "updated_at": "2026-07-28T10:05:00.000Z"
  }
}
```

---

### `GET /admin/venues/:venueId/notifications`

Returns a paginated list of notification outbox dispatch log records and per-status activity counts for a venue.

*Requires authorization (`manage_bookings`).*

**Query parameters:**
- `status` (string, optional — `scheduled`, `sending`, `sent`, `failed`, `cancelled`, `skipped`)
- `type` (string, optional — `reminder_t24`, `reminder_t2h`, `review_request`, `wallet_credit_issued`)
- `page` (integer, default 1)
- `limit` (integer, default 20)

**Response `200`:**
```json
{
  "success": true,
  "message": "Notification log",
  "data": [
    {
      "id": "<uuid>",
      "booking_id": "<uuid>",
      "wallet_transaction_id": null,
      "user": { "id": "<uuid>", "name": "Alex Player", "phone": "+919876543210" },
      "type": "reminder_t24",
      "status": "sent",
      "scheduled_for": "2026-07-29T10:00:00.000Z",
      "attempts": 1,
      "sent_at": "2026-07-29T10:00:05.000Z",
      "provider": "dry_run",
      "last_error": null,
      "created_at": "2026-07-28T10:00:00.000Z",
      "booking": {
        "id": "<uuid>",
        "slot_date": "2026-07-29T00:00:00.000Z",
        "session_start_time": "1970-01-01T16:30:00.000Z",
        "session_end_time": "1970-01-01T17:30:00.000Z"
      }
    }
  ],
  "meta": {
    "summary": { "sent": 1 },
    "pagination": { "page": 1, "limit": 20, "total": 1, "total_pages": 1 }
  }
}
```

The recipient is always the top-level `user` associated with the notification. Wallet-credit rows have a `wallet_transaction_id`, null `booking_id`, and no booking object. The log remains venue-permission scoped.

---

## 13. Error Response Format

All errors follow a consistent structure:

```json
{
  "error": {
    "code": "SLOT_NOT_AVAILABLE",
    "message": "This slot was just taken. Please select another.",
    "details": {}
  }
}
```

### Standard Error Codes

| Code | HTTP Status | Description |
|---|---|---|
| `SLOT_NOT_AVAILABLE` | 409 | A selected court unit is unavailable |
| `SLOTS_UNAVAILABLE` | 409 | One or more slot units taken during multi-slot hold attempt; returns list of unavailable units |
| `SLOTS_NOT_CONSECUTIVE` | 400 | Selected slot_start_times are not consecutive |
| `INCOMPATIBLE_SLOT_GRIDS` | 400 | The selected intervals have incompatible widths or boundaries |
| `INVALID_CALENDAR_CONFIGURATION` | 409 | The court calendar is ambiguous or invalid; requires operator intervention |
| `INVALID_PRICE_CONFIGURATION` | 409 | Required effective price data is missing or invalid |
| `HOLD_LIMIT_EXCEEDED` | 429 | Velocity check: 2 pending holds already active |
| `INVALID_CREDENTIALS` | 401 | Admin login: email not found or password incorrect |
| `ACCOUNT_SUSPENDED` | 403 | Admin account is suspended |
| `ACCOUNT_LOCKED` | 423 | Admin account locked after too many failed attempts |
| `ACCOUNT_NOT_ACTIVATED` | 403 | Admin activation email not yet completed |
| `FORCE_PASSWORD_CHANGE_REQUIRED` | 403 | Admin must change password before accessing protected routes |
| `ADMIN_SESSION_REQUIRED` | 403 | The operation requires an admin password session |
| `INVALID_ACTIVATION_TOKEN` | 400 | Activation token is wrong or expired (72h window) |
| `INVALID_RESET_TOKEN` | 400 | Password reset token is wrong or expired (1h window) |
| `PASSWORD_TOO_WEAK` | 400 | Password does not meet minimum requirements |
| `PASSWORD_MISMATCH` | 400 | `password` and `password_confirm` do not match |
| `PASSWORD_UNCHANGED` | 400 | Reset or change must use a different password |
| `INVALID_CURRENT_PASSWORD` | 400 | Current password failed verification |
| `EMAIL_ALREADY_EXISTS` | 409 | Admin provision: email already in use |
| `OTP_INVALID` | 400 | Wrong OTP entered |
| `OTP_EXPIRED` | 400 | Latest OTP is missing, expired or already consumed |
| `OTP_ATTEMPTS_EXCEEDED` | 400 | Latest OTP has reached its verification attempt limit |
| `OTP_COOLDOWN` | 400 | Phone resend cooldown active; includes `retry_after_seconds` |
| `OTP_RATE_LIMITED` | 429 | Shared OTP send/verify IP quota exceeded; includes `retry_after_seconds` |
| `ONBOARDING_INCOMPLETE` | 403 | JWT is valid but `users.name` is NULL; user must complete `/auth/onboarding` before accessing this resource |
| `INVALID_NAME` | 400 | Name failed validation (too short, empty, or too long) |
| `COUPON_INVALID` | 400 | Malformed, unknown, inactive, deleted, expired, future-dated, wrong-venue, or yields no discount for the selection |
| `COUPON_LIMIT_REACHED` | 400 | Total or per-phone redemption limit reached |
| `PRICE_OUT_OF_RANGE` | 409 | The calculated booking price exceeds the supported money range |
| `BOOKING_EXPIRED` | 410 | 10-minute hold expired before payment |
| `WAIVER_REQUIRED` | 422 | Payment attempted without waiver acceptance |
| `DUPLICATE_REVIEW` | 409 | A review already exists for this booking |
| `REWARD_ALREADY_REVEALED` | 409 | Reward instance already revealed |
| `REWARD_EXPIRED` | 410 | Reward instance past its expiry date |
| `REWARD_NOT_FOUND` | 404 | Instance not found or not owned by user |
| `VOUCHER_NOT_REDEEMABLE` | 409 | Redemption attempted on an unrevealed instance or a no-prize outcome |
| `VOUCHER_ALREADY_REDEEMED` | 409 | Voucher was already marked redeemed (first redemption wins) |
| `VOUCHER_EXPIRED` | 410 | Voucher redemption window (`voucher_valid_until`) has passed |
| `UNAUTHORIZED` | 401 | Missing or invalid token |
| `FORBIDDEN` | 403 | Insufficient permissions |
| `NOT_FOUND` | 404 | Resource does not exist |
| `INTERNAL_ERROR` | 500 | Unexpected server error |
