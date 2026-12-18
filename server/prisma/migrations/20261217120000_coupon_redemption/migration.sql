BEGIN;

ALTER TABLE "bookings" ADD COLUMN "coupon_rejection_code" VARCHAR(32),
  ADD CONSTRAINT "bookings_coupon_rejection_code_check" CHECK (
    "coupon_rejection_code" IS NULL OR (
      "status" = 'expired' AND "coupon_rejection_code" IN ('COUPON_INVALID', 'COUPON_LIMIT_REACHED')
    )
  );

CREATE UNIQUE INDEX "coupon_usages_booking_id_key" ON "coupon_usages"("booking_id");

CREATE TEMP VIEW "historical_coupon_redemptions" AS
SELECT booking."coupon_id", booking."id" AS "booking_id", booking."user_id",
       customer."phone", COALESCE(settlement."applied_at", booking."created_at") AS "used_at"
FROM "bookings" booking
JOIN "users" customer ON customer."id" = booking."user_id"
LEFT JOIN LATERAL (
  SELECT MIN(COALESCE(payment."applied_at", payment."created_at")) AS "applied_at"
  FROM "payments" payment
  WHERE payment."booking_id" = booking."id"
    AND (payment."applied_at" IS NOT NULL OR (payment."gateway" = 'cash' AND payment."status" = 'success'))
) settlement ON TRUE
WHERE booking."coupon_id" IS NOT NULL AND booking."discount_amount" > 0
  AND booking."booking_type" <> 'admin_block'
  AND (booking."status" IN ('confirmed', 'completed', 'walk_in')
    OR (booking."status" = 'cancelled' AND settlement."applied_at" IS NOT NULL))
  AND NOT EXISTS (SELECT 1 FROM "coupon_usages" usage WHERE usage."booking_id" = booking."id");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "historical_coupon_redemptions" WHERE "phone" IS NULL OR "phone" !~ '^\+91[6-9][0-9]{9}$') THEN
    RAISE EXCEPTION 'Historical coupon redemption has no canonical player phone. Review the affected booking before migrating.';
  END IF;
END $$;

INSERT INTO "coupon_usages" ("coupon_id", "booking_id", "user_id", "phone", "used_at")
SELECT "coupon_id", "booking_id", "user_id", "phone", "used_at" FROM "historical_coupon_redemptions";

DROP VIEW "historical_coupon_redemptions";
COMMIT;
