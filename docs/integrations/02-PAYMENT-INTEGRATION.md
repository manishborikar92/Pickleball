# Pickleball platform payment integration

Razorpay Standard Checkout is the online payment provider. Wallet credits are part of booking settlement, and venue staff can record cash for walk-ins. Currency for online Razorpay orders is INR.

## Environment and Dashboard

Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in the private API environment. Test and Live Mode use distinct keypairs and webhook configurations. The backend returns only the Key ID to the signed-in customer with a payable order. Use automatic capture in the Dashboard. Development and staging require Test Mode keys. The [Test Mode setup guide](04-RAZORPAY-TEST-SETUP.md) covers local credentials and the webhook tunnel. [Razorpay capture settings](https://razorpay.com/docs/payments/payments/capture-settings/)

## Booking and order creation

Confirm & Pay creates a ten-minute hold, accepts the waiver, and initiates payment through authenticated Next.js Server Actions. The booking locks the server-calculated price. The API rechecks owner, waiver, active hold and session deadline before reserving wallet credit and persisting a Razorpay payment. If wallet credits would leave less than ₹1 to pay, the API applies fewer credits so at least ₹1 remains when possible. A fully covered or free booking is settled internally. Amounts are stored in rupees with two decimal places and sent to Razorpay in integer paise.

The local transaction takes the booking lock and reserves wallet balance before the order API call. A unique receipt derived from the booking ID and a per-payment claim protect creation. An uncertain response is recovered by exact receipt lookup and amount/currency checks. An uncertain retry uses the original receipt and parameters. A definitive creation rejection with no matching order returns reserved credits and leaves the hold available. A subsequent request can re-evaluate the wallet balance under lock. Multiple attempts on an existing order keep its amount and wallet allocation fixed until the hold ends or settles. [Create an Order](https://razorpay.com/docs/api/orders/create/) · [Fetch All Orders](https://razorpay.com/docs/api/orders/fetch-all/)

## Checkout and verification

The venue booking page and booking retry view use the official Checkout script. The browser opens an INR/UPI checkout with the amount, Key ID and order ID returned by the API. Dismissing Checkout preserves the active hold. An eligible retry reopens the order. The browser shows pending when order creation or payment confirmation is uncertain. The existing booking detail page polls read-only state and lets the customer check again after the poll budget ends.

The Checkout handler forwards `razorpay_order_id`, `razorpay_payment_id`, and `razorpay_signature` to the owner-authenticated verification endpoint. The server compares the submitted and stored order IDs, validates HMAC-SHA256 of `stored_order_id|payment_id` with the API secret, and fetches the payment to check the order, amount, currency, and capture state. A valid authorization remains pending until capture. Checkout signatures are stored only for verified captures and are omitted from responses and logs. [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) · [Fetch Payment](https://razorpay.com/docs/api/payments/fetch-with-id/)

## Webhooks and reconciliation

Configure `POST /api/v1/payments/webhooks/razorpay` for `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, and `refund.failed`. The endpoint validates the HMAC-SHA256 in `X-Razorpay-Signature` over the raw JSON bytes with the independent webhook secret. It records supported events under the unique `X-Razorpay-Event-Id` and responds with 204 after storage. The event row retains the event name and necessary entity references. Reject a bad signature with 401, malformed signed input with 400, and let Razorpay retry when storage fails. [Validate and Test Webhooks](https://razorpay.com/docs/webhooks/validate-test/) · [Webhook best practices](https://razorpay.com/docs/webhooks/best-practices/)

A worker processes durable event, payment, and refund work using database leases. Checkout verification and reconciliation share the same capture transaction. The worker fetches current state so a late failed event cannot demote a capture. `payment.failed` applies to one attempt. `payment.captured` and `order.paid` can describe the same capture. Reconciliation checks unpaid orders after the hold expires and keeps unsuccessful work visible for review. After an outage, check Dashboard deliveries and application reconciliation for missing or paused work. [Payment events](https://razorpay.com/docs/webhooks/payments/) · [Order events](https://razorpay.com/docs/webhooks/orders/) · [Payment status recovery](https://razorpay.com/docs/payments/payment-gateway/payment-status-recovery/)

A captured payment is recorded as `success`. For an eligible hold, the booking and slots, a generated four-digit PIN, eligible rewards, and scheduled reminder and review outbox rows commit together. The owner sees the PIN on the confirmed booking detail. The PIN has no door or smart-lock integration. Late captures leave the expired hold and released slots as they are. The same transaction restores reserved credits where applicable and queues the refund for any captured amount the booking cannot use. Order creation uses `order_pending` before attaching an order, and `failed` for a definitive creation rejection. A payable order is `initiated` until capture.

## Refunds

Confirmed bookings follow the non-refundable policy. Facility-initiated cancellations are a separate wallet-credit policy described in the [business rules](../product/02-BUSINESS-LOGIC.md#7-cancellation-policy--wallet-credits).

An automatic refund returns a capture that could not be applied to a booking, such as payment that settles after the hold expires. A venue administrator with an admin-password session and `issue_credits` can request or look up an exceptional refund for an eligible unapplied Razorpay capture. The POST requires a reason and UUID `Idempotency-Key`. It rejects applied captures, paid confirmed or completed bookings, and cash or wallet ledger entries. Customers have a read-only refund status for an expired hold and no request control. Refund ledger states are `queued`, `pending`, `processed`, and `failed`.

An expired, disabled or exhausted coupon can also make a capture unapplied. Confirmation records the coupon rejection on the expired hold, releases slots, restores reserved credits, and queues the refund in one transaction. Checkout verification returns the coupon error even when a webhook processed the same capture first. Booking details continue to show refund progress. See [ADR-015](../adrs/ADR-015-venue-pricing-and-coupon-redemption.md).

The worker checks provider-side refundable balance and pending refunds. Retry of an ambiguous normal refund reuses the same receipt, request body, and `X-Refund-Idempotency` header. Razorpay `refund.processed` and `refund.failed` are independently reconciled, including provider-created refunds on linked payments. A definitive failure or exhausted work requires review before another request. [Normal Refund API](https://razorpay.com/docs/api/refunds/create-normal/) · [Refund events](https://razorpay.com/docs/webhooks/refunds/)

## Verification and operations

Use a disposable PostgreSQL database, run the real local API and web app, and forward Test Mode webhook deliveries using the setup guide. Test success, failure, dismissal, same-order retry, missed callbacks, duplicate delivery, late capture, and processed refunds. In the app and database, verify slots, PIN, reward issuance, wallet ledger, and notification scheduling. Compare process logs and the Razorpay and tunnel delivery records. Keep credential values and customer data out of reports. API paths and errors are in the [API specification](../specs/02-API-SPECIFICATION.md), and the clean migration and data preflight are in the [database operations guide](../operations/03-DATABASE-OPERATIONS.md).
