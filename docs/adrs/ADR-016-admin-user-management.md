# ADR-016 — Venue-scoped administrative identity management

**Status:** Approved — 2026-12-18

## Context

Admin credentials and customer wallets are global identity data. Roles, bookings and reward mechanisms belong to venues. The original planned `/admin/accounts` and `/admin/users` routes did not represent that authorization context. Phone numbers are customer login identifiers and wallet transactions need reliable accounting and attribution.

## Decision

- Use `/admin/venues/:venueId/accounts` and `/admin/venues/:venueId/users` for management, following ADR-014 and ADR-015. Auth owns credentials and invitations, Users owns phone and wallet operations, and the existing booking and reward serializers support history. Keep invitation issuance at `/auth/admin/invitations` per ADR-013.
- Require unrestricted admin-password sessions and current database permission at the selected venue. Require authority at every affected venue for global credential, phone and wallet operations. Customer access derives from existing non-block booking relationships. Super Admin grants and changes require Super Admin authority, self-suspension/demotion is prohibited and at least one usable Super Admin remains.
- Serialize account mutation and invitation issuance through an administrative advisory lock and user-row locks. Credential state, tokens, sessions, outbox and durable audit events commit together. Invitation link revocation retains the pending account, and withdrawal requires explicit reinvitation.
- Use the existing global wallet and credit ledger. Manual credits have a required reason, optional related booking, provenance and an actor/venue-scoped submission key. The user lock, unique key, ledger, audit and notification commit atomically. Extend the notification outbox with a unique wallet transaction source and a fourth utility template.
- Facility cancellation requires `manage_bookings` at the booking venue and `issue_credits` across the customer's associated venues. The booking-linked settlement credit uses the same wallet and attribution fields and a matching request can replay from the audit record. Zero-value cancellations remain auditable without a ledger entry. Cancellation-specific messages are deferred.
- Bind replacement-phone OTP challenges to actor, customer, venue and phone. Serialize phone reassignment, OTP verification and walk-in identity lookup with phone advisory locks. Keep the identity UUID stable and revoke customer OTP sessions on successful change. Coupon eligibility counts redemption against the phone and identity without rewriting historical rows.

## Alternatives considered

| Alternative | Trade-off |
|---|---|
| Flat `/admin/accounts` and `/admin/users` | Requires a separately provided venue context and diverges from the existing venue-owned operations. |
| Venue-local wallets | Changes platform-wide wallet behavior and requires a financial data migration. |
| Admin-only phone replacement with uniqueness validation | Permits unverified transfer of an OTP-authenticated identity. |
| Hard-delete withdrawn invitations | Loses lifecycle history and makes delayed email and retry handling ambiguous. |

## Consequences

No existing account-management consumers require migration because the former endpoints were planned. The new schema is additive with a nullable notification booking reference; deploy the migration and compatible API together. Live reset email and phone/credit WhatsApp delivery depend on the configured providers and approved templates. Interrupted wallet-credit delivery with an unknown result is marked for review rather than issuing another credit or automatically duplicating the message.
