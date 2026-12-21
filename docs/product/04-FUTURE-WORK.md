# Future Work

## Completed in This Platform Slice

- PostgreSQL/Prisma architecture decision and migrations (`schema.prisma`, current database constraints).
- Existing application domain modules: `auth`, `venues`, `bookings`, `payments`, `users` (wallet), `reviews`, `rewards`, `notifications`. Pending features within those modules are tracked below.
- Customer OTP authentication with environment-selected OTP providers.
- Access tokens, refresh tokens, refresh-token rotation, current-device logout, all-device logout, and session revocation.
- Admin password authentication, venue-scoped invitations, activation, email recovery, and forced password change. Live Resend delivery requires configuration and an approved smoke test.
- Admin account directory and lifecycle controls, venue-associated customer lookup and histories, manual wallet credit, verified phone change and login password visibility/lockout expiry (ADR-016).
- Customer onboarding through `POST /auth/onboarding`.
- Current-user profile through `GET /users/me`, self-service name updates through `PATCH /users/me`, and the authenticated `/dashboard/profile` editor.
- Booking availability, hold lock concurrency, waiver, Razorpay payment, wallet credits, reviews, and reward engine APIs.
- Venue-scoped operating hours, daily exceptions with date/court filtering, administrative court metadata and operational status management, cash walk-ins, administrative court blocks, and the admin bookings list.
- Venue-scoped overview metrics, facility-initiated cancellation with transactional wallet credit, and administrative court-block release (Gaps 4.1–4.3).
- In-process scheduler (`core/scheduler.js`) driving slot hold cleanup, payment reconciliation, reward expiry, and PostgreSQL outbox notification dispatch (T-24h/T-2h reminders, post-session review requests — ADR-011).
- Admin settings UI (`/admin/settings`) with accessible notification toggles and recent activity log.
- OpenAPI JSON and Swagger UI (`openapi.spec.js`).
- Generated Postman collection (`notifications.postman_collection.json`).
- Transactional empty-schema initialization and read-only seed validation for launch permissions, roles, venue, courts, base prices, standard schedules, and notification settings.
- Cookie-based frontend auth integration for customer login, onboarding, and route-guard session hydration.
- Unit, integration, OpenAPI, Postman-generator, frontend lint, frontend unit, and frontend build validation.

## Retained Current-Scope Implementation Work

These three items remain pending and are tracked in the [implementation audit](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md#3-feature-implementation-register).

- 6.1 — Customer choice to apply wallet credits at checkout.
- 6.2 — Independent booking-time and waiver-policy acknowledgement controls.
- 6.4 — Server-backed booking history pagination.

## Pending Activation of Existing Integrations

- WhatsApp Business API production credentials, phone-number ID and approved authentication template for customer and replacement-phone OTP. The current local setup uses sandbox OTP. Authorize a live delivery check before enabling production OTP delivery.
- Approve the four existing utility templates (`reminder_t24`, `reminder_t2h`, `review_request`, `wallet_credit_issued`), configure `NOTIFICATIONS_TRANSPORT_MODE=live`, and verify delivery. The existing dispatcher operates in dry-run mode until activation.
- Production OTP delivery monitoring and alerting.
- Resend sender and credentials are configured locally. Record authorized live invitation and recovery delivery evidence before marking verification complete.
- Razorpay core Test Mode workflows have been verified. Production credentials, merchant endpoint deployment and live-device verification remain operational checks.
- Production deployment environment, secrets, domains, HTTPS, and backup/restore procedures.

## Deferred Feature Work

- 3.3 — Operator-editable venue settings.
- 6.3 — Collapsible per-slot summary, additional date picker and court toggle cards; booking-history grouping from Gap 6.4 is deferred as well.
- 7.1 and 7.2 — Database-backed landing reviews and admin moderation UI. Existing review APIs remain available; verify static testimonials before public launch.
- 8.1 — Additional immediate WhatsApp notification types for booking confirmation, facility cancellation, late-capture refunds and cancellation-related credits.
- 9.1 — Cloudflare R2 integration and dynamic court image uploads, together with the previously deferred review photo upload. Existing static court images and reserved database fields remain sufficient for the current scope.

Other deferred items (including Redis, WebSockets/SSE, SMS fallback, inbound support, marketing, smart locks, multi-venue operations and optional tooling) remain listed in [audit Section 4](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md#4-explicitly-deferred-planned-follow-up-and-external-setup).

## Production Readiness and Future Tooling

- Before going live, confirm HTTPS, ingress configuration, backup and restore, application health and existing operational logging on the selected infrastructure.
- Advanced structured log sinks, uptime/error monitoring integrations and security-alert automation may follow later.
- Automated CI/CD workflow that runs Prisma validation, backend tests, frontend lint/tests/build, Postman generation and OpenAPI artifact publishing remains planned.

## Known Residual Risks

- The single baseline has passed catalog equivalence and scratch deployment. The actual populated development database reset remains subject to separate authorization. Empty-schema initialization requires the explicitly designated private bootstrap admin configuration.
- Admin lifecycle tests exercise a simulated email transport. See the setup guide for the remaining live delivery and rollout checks.
- `npm audit` reports moderate vulnerabilities in the current dependency tree; they should be reviewed before production hardening.
