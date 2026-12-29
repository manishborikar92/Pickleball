# ADR-017 — Venue administration and concurrent edits

**Status** — Approved

## Context

Operators may manage planned interruptions through Date Exceptions or edit a court’s operational status, depending on their permissions. The administrative reward and notification APIs used several ways to identify a venue. Configuration editors could overwrite changes made by another operator.

## Decision

- Use the existing dashboard shell with permission-aware tabs. The URL identifies the selected section and nonsensitive filters. Keep phone searches, voucher lookups and verification codes in local form state.
- Use the venue path for reward and notification management. Keep ownership with the respective domain modules. Customer reward reads and reveal use the customer router. The backend checks the password session, venue permission and resource scope.
- Use Date Exceptions to apply full or timed closures and modified hours to one court or all courts. Require `edit_schedule` and use the effective calendar to calculate operating capacity. Use the same status and expiry criteria for overview links and their booking lists.
- In the Date Exceptions editor, ask for the court scope explicitly and show the calendar effect before saving. After a stale edit, keep the draft and use the current exception revision only after the operator reviews it. Record the schedule effect before and after a change in the existing audit event.
- Require the observed timestamp for changes to hours, exceptions, base rates, pricing rules, coupons and reward configuration. Creating a missing rate requires explicit null and an absent row. Deleting a pricing rule requires its observed revision and records the previous definition. Compare it inside the venue edit lock. Advance the revision at least one millisecond on each successful edit. Recheck permissions and record the operation in the same transaction.
- Lock pending bookings in ID order before checking calendar commitments. This covers confirmations that began before expiry and have yet to commit. Use the effective calendar and stored intervals for the final check.
- Reuse the audit event model. Configuration writes use the actor as subject. Walk-ins and reward transitions identify the affected customer. Record resource IDs and operation metadata without storing voucher codes or credentials.

## Consequences

Apply the forward migration before deploying the API and web app together. Regenerate Postman from OpenAPI. The new contracts require current revisions and venue-qualified paths. The activity log uses booking permission. Changing delivery settings requires venue management permission.
