import { z } from "zod";
import { phoneSchema } from "./phone.js";
import { nameSchema } from "./name.js";
import { couponSchema } from "./coupon.js";

export const venueIdSchema = z.uuidv4();
export const adminDate = z.iso.date();
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time.");
const note = z.string().trim().min(1).max(500);
const weekdays = z.array(z.number().int().min(0).max(6)).min(1, "Select at least one weekday.").max(7);
const hoursFields = {
  day_of_week: weekdays,
  open_time: time,
  close_time: time,
  slot_duration_mins: z.literal([30, 60, 90, 120]),
  is_active: z.boolean(),
};
const checkHours = (value, context) => {
  if (value.open_time && value.close_time && value.open_time >= value.close_time) {
    context.addIssue({ code: "custom", path: ["close_time"], message: "Closing must be after opening." });
  }
};
export const createHoursSchema = z.strictObject({ ...hoursFields, court_id: venueIdSchema }).superRefine(checkHours);
export const updateHoursSchema = z.strictObject(hoursFields).partial().superRefine(checkHours);
export const exceptionSchema = z.strictObject({
  court_id: venueIdSchema.nullable(),
  exception_date: adminDate,
  exception_type: z.enum(["closed", "modified_hours", "blocked"]),
  open_time: time.optional(),
  close_time: time.optional(),
  reason: note.nullable(),
}).superRefine((value, context) => {
  if (value.exception_type === "closed") return;
  if (!value.open_time) context.addIssue({ code: "custom", path: ["open_time"], message: "Enter a start time." });
  if (!value.close_time) context.addIssue({ code: "custom", path: ["close_time"], message: "Enter an end time." });
  checkHours(value, context);
});

const selectionFields = {
  court_ids: z.array(venueIdSchema).min(1, "Select at least one court.").max(8),
  slot_date: adminDate,
  slot_start_times: z.array(time).min(1, "Select a time range.").max(12),
};
export const adminSelectionSchema = z.strictObject(selectionFields);
export const adminWalkInPreviewSchema = adminSelectionSchema.extend({ player_phone: phoneSchema.optional(), coupon_code: couponSchema.optional() });
export const adminWalkInSchema = z.strictObject({
  ...selectionFields,
  player_name: nameSchema,
  player_phone: phoneSchema,
  coupon_code: couponSchema.optional(),
  amount_paid: z.number().min(0).max(99999999.99),
  payment_method: z.literal("cash"),
  notes: note.optional(),
});
export const adminBlockSchema = z.strictObject({ ...selectionFields, reason: note });
export const adminBookingKind = z.enum(["walk_in", "admin_block"]);
export const bookingStatuses = ["pending_payment", "confirmed", "completed", "cancelled", "expired", "walk_in", "admin_block"];
