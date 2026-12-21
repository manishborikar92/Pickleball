# ADR-013 — Admin account lifecycle and password-scoped admin sessions

**Status** — Approved

**Date** — 2026-12-12

## Context

The Express auth module already owns password login and shared JWT sessions. Customer OTP and password sessions previously shared the same record shape and could inherit the same venue privileges. The product requires invitation-only provisioning, safe email-based credential setup and recovery, and enforced password changes.

## Decision

- Use `POST /auth/admin/invitations` for initial invitations and controlled resend. Require `super_admin` at the requested venue. Keep credential mutation and token confirmation in the auth module.
- Preserve `pending_activation` as the stored invited state. Activation and reset return the user to sign-in. Authenticated password change creates a replacement session and redirects to `/admin`.
- Record session authentication method in PostgreSQL. Derive privilege and forced-change state from the current session, credential, and venue assignments. Revoke legacy admin-associated sessions during rollout because their method cannot be recovered.
- Customer OTP verification always creates a `customer_otp` session, returns the effective customer role and chooses the next step from onboarding state. Linked admin assignments require a separate `admin_password` session for administrative access.
- Store purpose-bound digests and process token consumption, credential update, and revocation in one transaction. Serialize session writes for the same user with a database row lock.
- Reuse the PostgreSQL-backed scheduler pattern for transactional email. Encrypt pending payloads with a dedicated secret. Defer recovery account lookup until after enqueue to give known and unknown addresses the same response path. Use leased claims and Resend idempotency for bounded retries.

## Alternatives considered

| Alternative | Trade-off |
|---|---|
| Provisioning under `/admin/users` | That name is already used for customer lookup. An invitation resource names the authorization and delivery operation explicitly. |
| Invite or reset hash columns on the credential | A token table supports purpose, bounded expiry, revocation, unique lookup, and concurrent consumption with explicit database constraints. |
| Send email in the request handler | Provider latency would affect public recovery responses. A database outbox survives a restart and permits deduplicated retries. |
| Separate admin JWT system | A persisted method on the shared session retains the existing cookie, access token, and refresh contracts while giving the backend a reliable privilege boundary. |

## Consequences

ADR-016 extends this lifecycle with a venue-qualified account directory, durable invitation revocation/withdrawal, management audit events, administrative suspension, unlocking and forced reset. Invitation creation and resend retain their existing endpoint and Super Admin guard.

Deploy the compatible server and schema together and require affected admins to sign in again when a rollout revokes existing sessions. The current consolidated baseline includes the lifecycle schema. An authorized live provider check and operational monitoring are required before enabling live mail. See the [setup guide](../operations/02-SETUP-GUIDE.md#admin-lifecycle-email) and [database migration workflow](../operations/03-DATABASE-OPERATIONS.md#development-and-production-migration-workflows).
