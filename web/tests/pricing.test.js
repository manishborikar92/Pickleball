import assert from "node:assert/strict";
import test from "node:test";
import { couponQuoteFeedback, isCouponError } from "../src/lib/couponFeedback.js";
import { pricingDateTimeToIso, pricingLocalDateTime } from "../src/lib/pricingDates.js";
import { adjustmentInput, isTimedDiscount, ruleDeletionSchema, baseRateSchema, pricingPreviewSchema, adminCouponCreateSchema, adminCouponPatchSchema, adminRuleCreateSchema, adminRulePatchSchema } from "../src/lib/schemas/admin-pricing.js";
import { normalizePricePreviewResponse } from "../src/lib/normalizers.js";
import { getPaymentReceiptDetails } from "../src/lib/bookingEngine.js";

test("coupon feedback requires positive savings and distinguishes provisional and accepted quotes", () => {
  assert.equal(couponQuoteFeedback("FIRST10", { discountAmount: 0 }).kind, "error");
  assert.equal(couponQuoteFeedback("FIRST10", { discountAmount: 10, couponCheckPending: true }).kind, "pending");
  assert.equal(couponQuoteFeedback("FIRST10", { discountAmount: 10 }).message, "FIRST10 applied.");
  assert.equal(isCouponError("COUPON_LIMIT_REACHED"), true);
  assert.equal(isCouponError("SLOT_NOT_AVAILABLE"), false);
  assert.equal(normalizePricePreviewResponse({ coupon_check_pending: true, price_breakdown: { units: [{ court_id: 'c1', court_name: 'Court 1', slot_start_time: '09:00', slot_end_time: '10:00', unit_price: 500 }], subtotal: 500, coupon_discount: 30, tax: 0, total: 470 } }).couponCheckPending, true);
});

test("venue date editing uses the venue zone and rejects an ambiguous or missing local time", () => {
  assert.equal(pricingLocalDateTime("2027-01-01T04:15:00Z", "Asia/Kolkata"), "2027-01-01T09:45");
  assert.equal(pricingDateTimeToIso("2027-01-01T09:45", "Asia/Kolkata"), "2027-01-01T04:15:00.000Z");
  assert.equal(pricingDateTimeToIso("2027-01-01T09:45", "Asia/Kolkata", "2027-01-01T04:15:23.100Z"), "2027-01-01T04:15:23.100Z");
  assert.equal(pricingDateTimeToIso("2026-11-01T01:30", "America/New_York"), null);
  assert.equal(pricingDateTimeToIso("2026-03-08T02:30", "America/New_York"), null);
});

test("a fully discounted online booking reports that no payment was required", () => {
  const receipt = getPaymentReceiptDetails({ totalAmount: 0, creditsApplied: 0, taxAmount: 0, discountAmount: 500, payments: [{ gateway: "wallet", amount: 0, status: "success" }] });
  assert.equal(receipt.paymentModeLabel, "No payment required");
  assert.equal(receipt.displayAmount, 0);
  assert.equal(receipt.isWalletOnly, false);
});

test("base rate edits require a positive amount and an observed revision or explicit absence", () => {
  const valid = { amount: 550.25, expected_updated_at: "2026-12-27T09:00:00.000Z" };
  assert.ok(baseRateSchema.safeParse(valid).success);
  assert.ok(baseRateSchema.safeParse({ ...valid, expected_updated_at: null }).success);
  for (const amount of [0, -1, 0.001, 100000000, "500", null, NaN, Infinity]) {
    assert.equal(baseRateSchema.safeParse({ ...valid, amount }).success, false);
  }
  assert.equal(baseRateSchema.safeParse({ amount: 500 }).success, false);
  const query = { court_id: "22222222-2222-4222-8222-222222222222", slot_date: "2024-02-29", slot_start_time: "23:59" };
  assert.ok(pricingPreviewSchema.safeParse(query).success);
  for (const invalid of [{ slot_date: "2025-02-29" }, { slot_start_time: "24:00" }, { court_id: "other" }, { coupon_code: "FREE" }]) {
    assert.equal(pricingPreviewSchema.safeParse({ ...query, ...invalid }).success, false);
  }
});

test("unified adjustments derive the existing rule types and preserve scope on partial edits", () => {
  const input = new FormData();
  for (const [key, value] of Object.entries({
    name: "Morning", amount: "25.5", change: "increase", adjustment_type: "flat", court_id: "", priority: "0",
  })) input.set(key, value);
  const create = (inactive = false) => adminRuleCreateSchema.parse(adjustmentInput(input, null, inactive));
  assert.deepEqual(create().rule, { type: "court_modifier", value: 25.5, adjustment_type: "flat" });
  assert.equal(create().is_active, true);
  assert.equal(create(true).is_active, false);
  input.append("days", "Tuesday");
  assert.equal(create().rule.type, "time_modifier");
  input.set("change", "reduce");
  input.set("start_time", "09:00");
  input.set("end_time", "24:00");
  assert.equal(create().rule.type, "flash_sale");
  assert.equal(create().rule.value, -25.5);
  input.set("environment", "outdoor");
  input.set("court_id", "22222222-2222-4222-8222-222222222222");
  const row = create(true);
  assert.equal(row.rule.type, "court_modifier");
  assert.equal(isTimedDiscount(row.rule), true);
  assert.deepEqual(adjustmentInput(input, row, false), {});
  input.set("priority", "3");
  assert.deepEqual(adjustmentInput(input, row, false), { priority: 3 });
  input.set("adjustment_type", "percentage");
  const edit = adjustmentInput(input, row, false);
  assert.deepEqual(edit.rule, { ...row.rule, adjustment_type: "percentage" });
  input.set("amount", "101");
  assert.equal(adminRuleCreateSchema.safeParse(adjustmentInput(input)).success, false);
  assert.equal(ruleDeletionSchema.safeParse({ expected_updated_at: "2026-12-27T09:00:00.000Z" }).success, true);
  assert.equal(ruleDeletionSchema.safeParse({ expected_updated_at: null }).success, false);
});

test("pricing actions validate definitions and support small activation and priority patches", () => {
  const coupon = { code: " first10 ", discount_type: "percentage", discount_value: 10, max_uses_total: null,
    max_uses_per_phone: 1, valid_from: null, valid_until: null, is_active: true };
  assert.equal(adminCouponCreateSchema.parse(coupon).code, "FIRST10");
  assert.equal(adminCouponCreateSchema.safeParse({ ...coupon, discount_value: 101 }).success, false);
  const expected_updated_at = "2026-12-27T09:00:00.000Z";
  assert.equal(adminCouponPatchSchema.safeParse({ expected_updated_at, is_active: false }).success, true);
  assert.equal(adminCouponPatchSchema.safeParse({ expected_updated_at }).success, false);
  assert.equal(adminCouponPatchSchema.safeParse({ is_active: false }).success, false);
  assert.equal(adminCouponPatchSchema.safeParse({}).success, false);
  const rule = { name: "Lunch timed discount", court_id: null, priority: 10, is_active: true, rule: {
    type: "flash_sale", start_time: "12:00", end_time: "13:00", adjustment_type: "percentage", value: -50,
  } };
  assert.equal(adminRuleCreateSchema.safeParse(rule).success, true);
  assert.equal(adminRuleCreateSchema.safeParse({ ...rule, rule: { ...rule.rule, end_time: "10:00" } }).success, false);
  assert.equal(adminRulePatchSchema.safeParse({ expected_updated_at, priority: 32767 }).success, true);
  assert.equal(adminRulePatchSchema.safeParse({ expected_updated_at, priority: 32768 }).success, false);
});
