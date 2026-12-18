# ADR-004: Booking Consistency, Payment Abstraction, and Compliance Logging

## Status
Approved

## Context
The Pickleball court booking platform requires:
1. **Concurrency Safety**: Preventing two players from booking the same court at the same time.
2. **Payment integrity** with a single online provider and recoverable order, capture, and refund operations.
3. **Compliance Logging**: Keeping durable audit records of user waiver acceptances.

## Decision

### 1. Concurrency Strategy (Declarative Partial Index)
The original database guard is a **PostgreSQL partial unique index**:
```sql
CREATE UNIQUE INDEX "booking_slots_no_double_book"
ON "booking_slots" ("court_id", "slot_date", "slot_start_time")
WHERE "status" IN ('pending_payment', 'confirmed', 'walk_in', 'admin_block');
```
This constraint is evaluated atomically in database transactions at hold time. Conflicting concurrent inserts throw a `P2002` unique constraint violation, which the service layer catches and maps into structured `SLOTS_UNAVAILABLE` errors.

[ADR-014](ADR-014-admin-calendar-consistency.md) adds interval exclusion for shifted overlaps and short row locks for calendar revalidation and booking state changes.

### 2. Razorpay Standard Checkout

The API uses the Razorpay REST endpoints and initiates one order per booking from the stored price and wallet reservation. A stable receipt and database lease make concurrent initiation and uncertain responses recoverable. The web app opens Razorpay Standard Checkout in a modal, then an authenticated Server Action forwards the signed response. Checkout uses the API key secret. The webhook uses the independent secret and the raw request body.

A durable webhook event record and a shared capture transaction support repeat delivery and reconciliation. The booking lock protects the transition to confirmed, which also generates the access PIN, issues rewards, and schedules notifications. Expired holds release reserved credits and any later unapplied capture enters the refund ledger.

Coupon eligibility is rechecked before confirmation, and the usage row commits with the booking. A coupon rejection during capture uses the same wallet restoration and refund ledger, with a persisted rejection code on the expired hold. See [ADR-015](ADR-015-venue-pricing-and-coupon-redemption.md).

Options considered were the official Node SDK, direct REST with the existing fetch runtime, and a hosted redirect. Direct REST keeps the documented order and refund operations in a small client. Standard Checkout handles payment entry in the provider UI. See the [payment integration](../integrations/02-PAYMENT-INTEGRATION.md) for API and recovery decisions.

### 3. Compliance and Waiver Logging
To satisfy legal waiver evidence requirements, we store signing logs directly in the target `Booking` model fields (`waiverAccepted`, `waiverAcceptedAt`, `waiverIpAddress`) rather than implementing a separate, heavy database audit logging module or audit event store.

### 4. Hold Lifecycle
The `pending_payment` status represents both a hold and a pending transaction. The expiry routine releases affected slots and restores any reserved wallet credits. Provider attempts remain reconcilable after release. The sweeper and competing reservations use the same routine.

## Consequences
- **Robust Concurrency**: Database constraints serve as the final, absolute guard against double-bookings.
- **Improved Performance**: Database unique index lookups are significantly faster and consume fewer connection resources than application-managed locking states.
- **Gateway boundary**. The Razorpay REST client maintains authentication and API shape independently of booking transactions.
- **Simplified Auditing**: Waiver compliance audits require only simple queries on the `bookings` table.
