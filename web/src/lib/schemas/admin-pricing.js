import { z } from "zod";
import { couponSchema } from "./coupon.js";
import { adminDate, venueIdSchema } from "./admin-operations.js";

export const pricingWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const pricingRuleTypes = ["time_modifier", "court_modifier", "flash_sale"];
const maxMoney = 99999999.99;
const precision = (value) => Math.round(value * 100) / 100 === value;
const dateTime = z.iso.datetime({ offset: true }).nullable();
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const couponFields = {
  code: couponSchema,
  discount_type: z.enum(["flat", "percentage"]),
  discount_value: z.number().min(0.01).max(maxMoney).refine(precision, "Use at most two decimal places."),
  max_uses_total: z.number().int().min(1).max(2147483647).nullable(),
  max_uses_per_phone: z.number().int().min(1).max(32767),
  valid_from: dateTime,
  valid_until: dateTime,
  is_active: z.boolean(),
};

const validateCoupon = (value, context) => {
  if (value.discount_type === "percentage" && value.discount_value > 100) {
    context.addIssue({ code: "custom", path: ["discount_value"], message: "A percentage discount must be 100% or less." });
  }
  if (value.valid_from && value.valid_until && Date.parse(value.valid_until) <= Date.parse(value.valid_from)) {
    context.addIssue({ code: "custom", path: ["valid_until"], message: "Expiry must be after the start date." });
  }
};

const ruleFields = {
  name: z.string().trim().min(1).max(255),
  court_id: venueIdSchema.nullable(),
  priority: z.number().int().min(-32768).max(32767),
  is_active: z.boolean(),
  rule: z.strictObject({
    type: z.enum(pricingRuleTypes),
    days: z.array(z.enum(pricingWeekdays)).min(1).max(7).optional(),
    start_time: time.optional(),
    end_time: z.union([time, z.literal("24:00")]).optional(),
    environment: z.enum(["indoor", "outdoor"]).optional(),
    adjustment_type: z.enum(["flat", "percentage"]),
    value: z.number().min(-maxMoney).max(maxMoney).refine(precision, "Use at most two decimal places."),
  }).superRefine((rule, context) => {
    const issue = (field, message) => context.addIssue({ code: "custom", path: [field], message });
    if (rule.value === 0 || (rule.adjustment_type === "percentage" && rule.value < -100)) issue("value", "Enter a nonzero adjustment of at least −100% for percentage reductions.");
    if (rule.type === "flash_sale" && rule.value >= 0) issue("value", "A timed discount must reduce the price.");
    if ((rule.start_time || rule.type === "flash_sale") && !rule.end_time) issue("end_time", "Enter an end time.");
    if ((rule.end_time || rule.type === "flash_sale") && !rule.start_time) issue("start_time", "Enter a start time.");
    if (rule.start_time && rule.end_time && rule.start_time >= rule.end_time) issue("end_time", "End time must be later than start time.");
    if (rule.type === "time_modifier" && !rule.start_time && !rule.days) issue("start_time", "Choose weekdays or a time window.");
    if (rule.environment && rule.type !== "court_modifier") issue("environment", "Choose an environment only for a court modifier.");
  }),
};

const revision = z.iso.datetime({ precision: 3 });
export const baseRateSchema = z.strictObject({
  amount: z.number().min(0.01).max(maxMoney).refine(precision, "Use at most two decimal places."),
  expected_updated_at: revision.nullable(),
});
export const pricingPreviewSchema = z.strictObject({
  court_id: venueIdSchema,
  slot_date: adminDate,
  slot_start_time: time,
});
const nonEmptyPatch = (value) => Object.keys(value).some(key => key !== "expected_updated_at" && value[key] !== undefined);
export const adminCouponCreateSchema = z.strictObject(couponFields).superRefine(validateCoupon);
export const adminCouponPatchSchema = z.strictObject(couponFields).partial().extend({ expected_updated_at: revision }).refine(nonEmptyPatch).superRefine(validateCoupon);
export const adminRuleCreateSchema = z.strictObject(ruleFields);
export const adminRulePatchSchema = adminRuleCreateSchema.partial().extend({ expected_updated_at: revision }).refine(nonEmptyPatch);
