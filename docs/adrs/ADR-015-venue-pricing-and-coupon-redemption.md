# ADR-015 — Venue pricing and coupon redemption

## Status

Approved — 2026-12-17

## Context

Pricing rules and coupons were already used by booking quotes. Coupons could be provisioned through a Prisma script, and confirmation did not track their usage. The original pricing API draft used flat PATCH paths, while the implemented venue calendar in ADR-014 places both collections and their items under the venue. Razorpay may capture a payment before the API can decide whether to confirm its booking.

## Decision

- Venues owns `/admin/venues/:venueId/coupons` and `/admin/venues/:venueId/pricing-rules`, including their `/:id` PATCH routes and the pricing rule DELETE route. All operations require an admin-password session and `edit_pricing` at the venue. The CLI shares coupon creation and validation with the API and supports `venue_id = NULL` for platform-wide coupons.
- Venues also owns `GET /admin/venues/:venueId/base-rates`, `PUT /admin/venues/:venueId/base-rates/:courtId` and `GET /admin/venues/:venueId/pricing-preview` under the same permission. A rate write compares the observed revision or explicit absence under the venue edit lock and audits the change. The pricing-only preview uses the booking engine for a single slot without coupons or availability checks. The existing `flash_sale` discriminator represents a recurring timed discount.
- The adjustment editor derives the existing rule type from schedule, direction and environment. The booking engine continues to apply matching adjustments in priority order. Operators can save inactive rules, deactivate them reversibly or delete them permanently. DELETE checks the observed revision under the venue edit lock and writes the previous rule to the audit event in the same transaction. Stored amounts survive deletion.
- Bookings owns quote and redemption. Price calculation keeps the existing modifier order and held amounts. Quotes and holds check eligibility without reserving usage. Guest quotes mark the phone check as pending, and walk-ins supply the player’s phone.
- Confirmation locks the coupon row, reads the current definition and committed usage counts, and writes the usage row in the same transaction as the booking and its side effects. The `booking_id` unique index protects replays. The coupon row serializes redemptions for the same coupon across venues. Capture and wallet paths acquire the booking and user locks before the coupon lock. Walk-ins resolve overlapping reservations before locking the coupon.
- A capture for a coupon that can no longer be redeemed uses the unapplied capture path. Persist the coupon rejection on the expired booking, release slots, restore any reserved wallet credits, and enqueue the refund in one transaction. This lets authenticated verification report the same rejection after a webhook processed it.

## Consequences

ADR-016 extends per-phone eligibility to count the same customer identity's existing usage when a verified phone change occurs. Historical `coupon_usages.phone` values remain the canonical phone at redemption time.

A popular coupon serializes its confirmation checks through one row. Different coupons can proceed independently, and the reading queries use the existing usage index. Several holds can quote the last available redemption, but only the first successful confirmation consumes it. The consolidated baseline includes the coupon usage ledger and its integrity constraints. See the [database migration workflow](../operations/03-DATABASE-OPERATIONS.md#development-and-production-migration-workflows).
