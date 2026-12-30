# ADR-014: Calendar and reservation consistency

## Status

Approved on 2026-12-13.

## Context

Operators can change hours, change slot duration, and apply daily exceptions while customers reserve courts. After regridding, a new slot can intersect an existing reservation even when its start time differs. A schedule edit can also race with a reservation that was validated on the old grid.

## Decision

- Venues owns the effective calendar. Bookings owns reservation, payment, and slot state. The admin API nests both domains beneath `/admin/venues/:venueId` and resolves each operation against that venue's permission.
- Public availability projects closure, effective hours and public reason codes from the same calendar that generates slots. An unusable schedule excludes the affected court from selection. Modified-hours writes evaluate each affected court's slot duration under the venue edit lock.
- Keep the partial unique index from ADR-004. Add a partial GiST exclusion constraint for half-open date-and-time intervals on the same court. The same occupying statuses participate in both guards.
- Take a shared venue row lock at the beginning of reservation writes. Calendar edits take a conflicting row lock on that venue. Validate the latest calendar inside the transaction and keep payment-provider and notification transport calls outside it. Protect booking state transitions separately with a booking row lock.
- Court management uses `GET /admin/venues/:venueId/courts` and `PATCH /admin/venues/:venueId/courts/:courtId` with `manage_courts`. A court edit takes the venue edit lock. Before changing status to offline, lock relevant pending bookings in ID order and re-read commitments so a payment confirmation started before expiry cannot race the closure. Reject ongoing or future customer sessions and live holds. Use `updated_at` as the revision for stale-edit protection. Reactivation checks the current base rate under the same lock and rejects missing or invalid rates.
- Use the booking ledger and confirmation hooks for walk-ins. Store a successful cash payment, issue eligible rewards, and enqueue enabled notifications in the reservation transaction.
- Use a venue- and actor-scoped request key and fingerprint to make admin booking creation replayable. A booking's stored interval is authoritative across schedule edits.
- Administrative cancellation takes the shared venue lock and a venue-qualified booking row lock, then transitions every child slot and parent to `cancelled` together. Cancellation is strictly pre-start. Credit, notification voiding and audit are committed within the cancellation transaction.
- The venue overview uses a repeatable-read reporting snapshot and the same effective calendar; customer utilization intersects confirmed, walk-in and completed stored intervals with eligible operating capacity.

## Alternatives considered

Exact-start uniqueness alone leaves shifted overlaps unprotected. A venue-wide exclusive lock for every reservation would serialize unrelated court selections. The selected approach permits concurrent reservation transactions while PostgreSQL arbitrates overlaps.

## Consequences

The consolidated baseline includes `btree_gist` and both active-booking overlap protections. Calendar mutations serialize within a venue. The transactional read may be briefly delayed when an operator edits the calendar. See the [database migration workflow](../operations/03-DATABASE-OPERATIONS.md#development-and-production-migration-workflows).
