BEGIN;
ALTER TABLE "base_prices"
  DROP CONSTRAINT "base_prices_amount_non_negative",
  ADD CONSTRAINT "base_prices_amount_positive"
  CHECK ("amount" BETWEEN 0.01 AND 99999999.99);
COMMIT;
