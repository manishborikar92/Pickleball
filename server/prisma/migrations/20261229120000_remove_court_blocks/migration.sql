BEGIN;

-- Released blocks still carry their original booking type. Their slots cascade.
DELETE FROM "admin_audit_events"
WHERE "action" IN ('booking:block_created', 'booking:block_released');

DELETE FROM "bookings" WHERE "booking_type" = 'admin_block';

-- Partial indexes and checks that compare enum values must bind to the new types.
ALTER TABLE "booking_slots" DROP CONSTRAINT "booking_slots_no_overlap";
DROP INDEX "booking_slots_no_double_book";
DROP INDEX "bookings_customer_request_key";

ALTER TABLE "bookings"
  DROP CONSTRAINT "bookings_coupon_rejection_code_check",
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "booking_type" DROP DEFAULT;

ALTER TYPE "BookingStatus" RENAME TO "BookingStatus_old";
ALTER TYPE "BookingType" RENAME TO "BookingType_old";
CREATE TYPE "BookingStatus" AS ENUM ('pending_payment', 'confirmed', 'expired', 'cancelled', 'walk_in', 'completed');
CREATE TYPE "BookingType" AS ENUM ('online', 'walk_in');

ALTER TABLE "bookings"
  ALTER COLUMN "status" TYPE "BookingStatus" USING "status"::text::"BookingStatus",
  ALTER COLUMN "booking_type" TYPE "BookingType" USING "booking_type"::text::"BookingType";
ALTER TABLE "booking_slots"
  ALTER COLUMN "status" TYPE "BookingStatus" USING "status"::text::"BookingStatus";

ALTER TABLE "bookings"
  ALTER COLUMN "status" SET DEFAULT 'pending_payment',
  ALTER COLUMN "booking_type" SET DEFAULT 'online',
  ADD CONSTRAINT "bookings_coupon_rejection_code_check" CHECK (
    "coupon_rejection_code" IS NULL
    OR ("status" = 'expired' AND "coupon_rejection_code" IN ('COUPON_INVALID', 'COUPON_LIMIT_REACHED'))
  );

DROP TYPE "BookingStatus_old";
DROP TYPE "BookingType_old";

CREATE UNIQUE INDEX "booking_slots_no_double_book"
ON "booking_slots" ("court_id", "slot_date", "slot_start_time")
WHERE "status" IN ('pending_payment', 'confirmed', 'walk_in');

ALTER TABLE "booking_slots"
  ADD CONSTRAINT "booking_slots_no_overlap"
  EXCLUDE USING gist (
    "court_id" public.gist_uuid_ops WITH =,
    tsrange("slot_date" + "slot_start_time", "slot_date" + "slot_end_time", '[)') WITH &&
  )
  WHERE ("status" IN ('pending_payment', 'confirmed', 'walk_in'));

CREATE UNIQUE INDEX "bookings_customer_request_key"
ON "bookings" ("user_id", "request_key")
WHERE "booking_type" = 'online' AND "request_key" IS NOT NULL;

COMMIT;
