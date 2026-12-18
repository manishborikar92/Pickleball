# Future Work

## Completed in This Platform Slice

- PostgreSQL/Prisma architecture decision and migrations (`schema.prisma`, `20260727104633_notifications`).
- Complete application domain modules: `auth`, `venues`, `bookings`, `payments`, `users` (wallet), `reviews`, `rewards`, `notifications`.
- Customer OTP authentication with environment-selected OTP providers.
- Access tokens, refresh tokens, refresh-token rotation, current-device logout, all-device logout, and session revocation.
- Admin password authentication, venue-scoped invitations, activation, email recovery, and forced password change. Live Resend delivery requires configuration and an approved smoke test.
- Admin account directory and lifecycle controls, venue-associated customer lookup and histories, manual wallet credit, verified phone change and login password visibility/lockout expiry (ADR-016).
- Customer onboarding through `POST /auth/onboarding`.
- Current-user profile through `GET /users/me`, self-service name updates through `PATCH /users/me`, and the authenticated `/dashboard/profile` editor.
- Booking availability, hold lock concurrency, waiver, Razorpay payment, wallet credits, reviews, and reward engine APIs.
- Venue-scoped operating hours, daily exceptions, cash walk-ins, administrative court blocks, and the admin bookings list.
- In-process scheduler (`core/scheduler.js`) driving slot hold cleanup, payment reconciliation, reward expiry, and PostgreSQL outbox notification dispatch (T-24h/T-2h reminders, post-session review requests — ADR-011).
- Admin settings UI (`/admin/settings`) with accessible notification toggles and recent activity log.
- OpenAPI JSON and Swagger UI (`openapi.spec.js`).
- Generated Postman collection (`notifications.postman_collection.json`).
- Idempotent Prisma seed script for launch permissions, roles, venue, courts, base prices, standard schedules, and notification settings.
- Cookie-based frontend auth integration for customer login, onboarding, and route-guard session hydration.
- Unit, integration, OpenAPI, Postman-generator, frontend lint, frontend unit, and frontend build validation.

## Pending External Setup

- WhatsApp Business API production credentials, approved utility templates (`reminder_t24`, `reminder_t2h`, `review_request`, `wallet_credit_issued`), phone-number ID, and setting `NOTIFICATIONS_TRANSPORT_MODE=live` (~30 days out).
- Production OTP delivery monitoring and alerting.
- Verified Resend sender, secrets, scheduler, and an approved live delivery check for admin invitation and recovery email.
- Razorpay production credentials and live merchant endpoint deployment.
- Cloudflare R2 credentials and storage provider implementation for court/review images.
- Production deployment environment, secrets, domains, HTTPS, and backup/restore procedures.

## Required Future Codebase Updates

- Production observability upgrades: structured log sink, uptime checks, error monitoring, audit events, and security alerts.
- CI/CD workflow that runs Prisma validation, migrations in deploy mode, backend tests, frontend lint/tests/build, Postman generation, and OpenAPI artifact publishing.

## Known Residual Risks

- The development database contains the new schema and launch seed data. The first admin account is only created when seed admin environment variables are supplied.
- Admin lifecycle tests exercise a simulated email transport. See the setup guide for the remaining live delivery and rollout checks.
- `npm audit` reports moderate vulnerabilities in the current dependency tree; they should be reviewed before production hardening.
