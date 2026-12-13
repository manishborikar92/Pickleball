BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "booking_slots" a
    JOIN "booking_slots" b
      ON b."court_id" = a."court_id"
      AND b."slot_date" = a."slot_date"
      AND b."id" > a."id"
      AND a."slot_start_time" < b."slot_end_time"
      AND b."slot_start_time" < a."slot_end_time"
    WHERE a."status" IN ('pending_payment', 'confirmed', 'walk_in', 'admin_block')
      AND b."status" IN ('pending_payment', 'confirmed', 'walk_in', 'admin_block')
  ) THEN
    RAISE EXCEPTION 'Overlapping active booking slots must be resolved before applying the admin booking calendar migration';
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

ALTER TYPE "PaymentGateway" ADD VALUE 'cash';

ALTER TABLE "bookings"
  ADD COLUMN "created_by" UUID,
  ADD COLUMN "request_key" UUID,
  ADD COLUMN "request_fingerprint" CHAR(64),
  ADD CONSTRAINT "bookings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "bookings_admin_request_key" ON "bookings" ("venue_id", "created_by", "request_key");

ALTER TABLE "booking_slots"
  ADD CONSTRAINT "booking_slots_no_overlap"
  EXCLUDE USING gist (
    "court_id" public.gist_uuid_ops WITH =,
    tsrange("slot_date" + "slot_start_time", "slot_date" + "slot_end_time", '[)') WITH &&
  )
  WHERE ("status" IN ('pending_payment', 'confirmed', 'walk_in', 'admin_block'));

COMMIT;
