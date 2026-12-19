# Pickleball Platform — Project Overview

## 1. Project Description

A Pickleball Court Booking Platform designed for frictionless user-facing bookings and a capable admin backend. The platform launches at a single facility (Besa, Nagpur) with two courts and a small operator team. The schema and architecture are structured from day one to support future expansion to multiple venues without structural rewrites — but the multi-venue operational layer is not built at launch.

---

## 2. MVP Scope vs. Future Enhancements

This distinction is maintained throughout all documents. The single-venue launch retains existing functionality and the eight pending application gaps listed below. Deferred features are tracked separately in the [implementation audit](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md).

### Implemented Application Functionality
- Court booking with row-level slot locking and 10-minute hold
- **Dual-surface authentication:** WhatsApp OTP (customers) via both modal (booking context) and dedicated `/login` `/onboarding` pages; email + password (admins) via `/admin/login` — both share the same JWT layer
- Razorpay UPI-only payment with full webhook handling and idempotency
- Monetary wallet credit system, including authorized manual credits; facility-initiated cancellation remains pending.
- Dynamic pricing (base price + time/day modifiers + coupon)
- Schedule management with daily exceptions
- Walk-in and admin-block entry
- Digital waiver and no-cancellation acknowledgment
- Admin credential-based auth (email + password) with venue-scoped invitations, activation, password recovery, and enforced password changes
- Administrative account and customer management at `/admin/users`, including lifecycle controls, histories, manual credits and verified phone updates
- Reviews (stars + text) and permission-protected moderation APIs. Public review publication and the moderation UI are deferred.
- Reward Engine (scratch-card overlay auto-presents at confirm; voucher-only prizes with staff redemption — ADR-010)
- Scheduled Notifications infrastructure (T-24h/T-2h reminders, post-session review requests via PostgreSQL outbox scheduler — ADR-011)

### Retained Current-Scope Work (Pending Implementation)

| Area | Remaining requirement | Audit gap |
|---|---|---|
| Schedule | Court filter for daily exceptions | 3.1 |
| Courts | Edit basic court metadata and operational status, including maintenance/offline | 3.2 |
| Admin overview | Venue-scoped revenue, utilization, pending holds and daily activity | 4.1 |
| Bookings | Facility-initiated cancellation with transactional wallet credit | 4.2 |
| Court blocks | Release administrative blocks and refresh availability | 4.3 |
| Checkout | Customer choice to use wallet credits | 6.1 |
| Waiver | Independent booking-time and policy acknowledgement checkboxes | 6.2 |
| Booking history | Server-backed pagination | 6.4 |

Live activation and verification of the existing WhatsApp, Resend and Razorpay integrations are operational work. The current scope uses existing service integrations and local static court assets.

### Deferred — Architecture-Ready, Not Built at Launch

| Feature | Reason to Defer | When to Add |
|---|---|---|
| Redis-backed cache / distributed rate limiting | PostgreSQL-backed sessions provide launch revocation; Redis is not needed until traffic or multi-instance rate limits require it | When API traffic or background jobs justify a shared cache |
| Real-time slot sync (WebSockets / SSE) | Low concurrency; "slot taken" error on click is acceptable | When concurrent booking contention is noticeable |
| WhatsApp inbound support webhook | A contact phone number on the landing page is sufficient | When support volume justifies a structured inbox |
| SMS fallback for OTP | WhatsApp penetration is very high in India | If OTP delivery failures are reported |
| Automated settlement reconciliation | Manual review via Razorpay dashboard is sufficient | At ~50+ daily transactions |
| Multi-venue operational layer | Schema is venue-aware from day one; operational UI waits for a second location | When a second venue is added |
| Court and review image uploads (Cloudflare R2) | Static court images are available; schema fields are reserved | Future approved media integration |
| Operator-editable venue settings | Current single venue uses controlled venue configuration | When operators need self-service settings |
| Checkout presentation enhancements and booking-history grouping | Current functional selection, summaries and status filtering are retained | Future UX iteration |
| Database-backed landing reviews and admin moderation UI | Protected review and moderation APIs already exist | When dynamic public reviews are approved |
| Additional immediate WhatsApp booking, cancellation and refund notices | Existing OTP, scheduled and manual-credit notification types are retained | After live verification of existing templates |

---

## 3. Technology Stack

| Layer | Technology | Notes |
|---|---|---|
| Frontend | Next.js (JavaScript) | Static landing pages + dynamic booking app |
| Styling | Tailwind CSS | Utility-first; dark theme with yellow-green (`#CBFF00`) accent |
| Backend | Express.js (JavaScript) | REST API; permission-guarded routes via `requirePermission()` middleware resolving through the RBAC tables |
| Database | PostgreSQL | ACID compliance, row-level locking, JSONB for flexible pricing rules |
| Auth | Short-lived JWT access tokens + rotating opaque refresh tokens | Customers: WhatsApp OTP. Admin credential schema is in place for super_admin/manager/staff. Session revocation is backed by `auth_sessions` and `refresh_tokens`; role resolution always comes from `venue_user_roles` |
| OTP & Messaging | Meta WhatsApp Cloud API (direct) | OTP. Scheduled reminders and review requests use a PostgreSQL outbox (dry-run until Meta templates are set — ADR-011) |
| Payments | Razorpay Payment Gateway (UPI only) | Standard Checkout with authenticated server verification and signed webhooks. See `docs/integrations/02-PAYMENT-INTEGRATION.md` |
| Media | Local static assets | Court images from `web/public`; R2 integration and uploads are deferred |
| Background Jobs | Core Scheduler (`core/scheduler.js`) | In-process sequential interval runner driving slot expiry, holds, payment reconciliation, reward expiry, and outbox notification dispatch |
| Real-time Sync | **Deferred** | Socket.io or SSE when concurrent contention becomes a real problem |
| Hosting / Infra | Hetzner + Dokploy + Cloudflare (planned) | Backend/Postgres managed via Dokploy; frontend requires a compatible Next.js server runtime. Confirm the existing deployment environment before launch. |

---

## 4. System Architecture

### 4.1 Architectural Style

The platform follows a **headless architecture**: the Next.js frontend communicates exclusively with the Express.js backend over a versioned REST API. The backend owns all business logic; the frontend never calculates prices, slot availability, or booking states.

### 4.2 Multi-Tenancy Model

**Architecture-ready from day one; operational layer deferred.**

Every core table includes a `venue_id` foreign key. The server resolves the single active venue internally — no venue-switching UI, no multi-venue admin dashboard, no `x-venue-id` header requirement at launch. When a second venue is added, the schema requires no changes; only the operational layer (venue selector, per-venue admin scoping) is built at that point.

### 4.3 Domain Breakdown

| Domain | Purpose |
|---|---|
| **Venue & Courts** | Venue configuration, court metadata, court status |
| **Identity & RBAC** | Global user profiles; contextual role assignments per venue via `venue_user_roles`; permission-based route guards |
| **Scheduling & Pricing** | Operating hours, daily overrides, dynamic pricing rules, coupons |
| **Booking & Transactions** | Slot locking, state machine, payments, wallet credits |
| **Communications & Rewards** | WhatsApp notifications, review system, Reward Engine (architecture-ready) |

### 4.4 Key Integration Points (Launch)

```
User Browser / Mobile
        │
        ▼
  Next.js Frontend
        │ (REST API)
        ▼
  Express.js Backend
   ├── PostgreSQL (primary data store)
   ├── Razorpay Gateway (payment + webhooks)
   ├── WhatsApp API (OTP and existing notifications)
   └── Resend (admin invitation and recovery email)

  Core scheduler (booking expiry, reconciliation, rewards, notification outbox)
```

> Redis, WebSockets and Cloudflare R2 are deferred. The existing in-process scheduler and PostgreSQL notification outbox are part of the current architecture.

---

## 5. Environments

| Environment | Purpose |
|---|---|
| Development | Local development with seeded test data |
| Staging | Pre-production; Razorpay Test Mode + WhatsApp test OTPs |
| Production | Live; Besa Nagpur facility |

---

## 6. Non-Functional Requirements

| Requirement | Target |
|---|---|
| Double-booking | Zero tolerance; enforced at the database layer |
| Slot lock duration | 10 minutes from selection to payment |
| OTP validity | 5 minutes by default, environment-configurable |
| Auth session lifecycle | Short-lived access tokens; refresh tokens rotate on every refresh and can be revoked per device or all devices |
| Payment webhook idempotency | Must handle duplicate signals without side effects |
| Legal compliance | Digital liability waiver with logged timestamp, IP, and verified phone |
| Accessibility | Yet to be decided |
