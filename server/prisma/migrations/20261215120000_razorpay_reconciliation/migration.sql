CREATE TYPE "RefundStatus" AS ENUM ('queued', 'pending', 'processed', 'failed');

ALTER TABLE "payments" ADD CONSTRAINT "payments_gateway_fields_check" CHECK (
  ("gateway" = 'razorpay' AND "currency" = 'INR' AND "amount" >= 1 AND "receipt" IS NOT NULL
    AND ("status" NOT IN ('initiated', 'success') OR "razorpay_order_id" IS NOT NULL)
    AND ("status" <> 'success' OR ("razorpay_payment_id" IS NOT NULL AND "captured_at" IS NOT NULL)))
  OR
  ("gateway" <> 'razorpay' AND "status" = 'success' AND "receipt" IS NULL
    AND "razorpay_order_id" IS NULL AND "razorpay_payment_id" IS NULL AND "razorpay_signature" IS NULL)
);

CREATE UNIQUE INDEX "payments_one_razorpay_order_per_booking" ON "payments"("booking_id") WHERE "gateway" = 'razorpay';
CREATE INDEX "payments_next_attempt_at_idx" ON "payments"("next_attempt_at");

-- Customer hold replays use a separate scope from the existing admin idempotency index.
CREATE UNIQUE INDEX "bookings_customer_request_key" ON "bookings"("user_id", "request_key")
  WHERE "booking_type" = 'online' AND "request_key" IS NOT NULL;

CREATE TABLE "refunds" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "payment_id" UUID NOT NULL,
  "razorpay_payment_id" VARCHAR(64) NOT NULL,
  "razorpay_refund_id" VARCHAR(64),
  "request_key" VARCHAR(64),
  "request_fingerprint" CHAR(64),
  "receipt" VARCHAR(40),
  "actor_id" UUID,
  "reason" VARCHAR(255) NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL CHECK ("amount" > 0),
  "status" "RefundStatus" NOT NULL,
  "next_attempt_at" TIMESTAMPTZ(6),
  "lease_until" TIMESTAMPTZ(6),
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "processed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "refunds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "refunds_processed_check" CHECK ("status" <> 'processed' OR ("razorpay_refund_id" IS NOT NULL AND "processed_at" IS NOT NULL))
);

CREATE UNIQUE INDEX "refunds_razorpay_refund_id_key" ON "refunds"("razorpay_refund_id");
CREATE UNIQUE INDEX "refunds_request_key_key" ON "refunds"("request_key");
CREATE UNIQUE INDEX "refunds_receipt_key" ON "refunds"("receipt");
CREATE INDEX "refunds_payment_id_status_idx" ON "refunds"("payment_id", "status");
CREATE INDEX "refunds_next_attempt_at_idx" ON "refunds"("next_attempt_at");
CREATE UNIQUE INDEX "refunds_one_active_request_per_capture"
  ON "refunds"("razorpay_payment_id") WHERE "receipt" IS NOT NULL AND "status" IN ('queued', 'pending');

CREATE TABLE "razorpay_webhook_events" (
  "id" VARCHAR(100) NOT NULL,
  "event_type" VARCHAR(40) NOT NULL,
  "event" JSONB NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(6),
  "lease_until" TIMESTAMPTZ(6),
  "processed_at" TIMESTAMPTZ(6),
  "last_error_code" VARCHAR(64),
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "razorpay_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "razorpay_webhook_events_next_attempt_at_idx" ON "razorpay_webhook_events"("next_attempt_at");
