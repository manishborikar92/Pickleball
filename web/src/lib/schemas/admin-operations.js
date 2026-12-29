import { z } from "zod";
import { phoneSchema } from "./phone.js";
import { nameSchema } from "./name.js";
import { couponSchema } from "./coupon.js";

export const venueIdSchema = z.uuidv4();
export const adminDate = z.iso.date().refine((value) => !value.startsWith("0000-"), "Enter a valid date.");
export const courtStatuses = ["active", "maintenance", "offline"];
const courtText = z.string().trim().min(1).refine((value) => !value.includes("\0"), "Enter valid text.");
export const courtPatchSchema = z.strictObject({
  name: courtText.max(100).optional(),
  surface_type: courtText.max(50).nullable().optional(),
  status: z.enum(courtStatuses).optional(),
  expected_updated_at: z.iso.datetime({ precision: 3 }),
}).refine(({ name, surface_type, status }) => [name, surface_type, status].some((value) => value !== undefined), {
  message: "Change at least one court field.",
});

export function getScheduleFilters(params = {}, today) {
  const query = {};
  let filterError = "";
  const supplied = (value) => value !== undefined && value !== "";
  if (adminDate.safeParse(params.from).success) query.from = params.from;
  else if (supplied(params.from)) filterError = "Enter a valid start date.";
  else if (!params.history && params.from !== "") query.from = today;
  if (adminDate.safeParse(params.to).success) query.to = params.to;
  else if (supplied(params.to)) filterError ||= "Enter a valid end date.";
  if (!query.from) query.history = "1";
  if (venueIdSchema.safeParse(params.court_id).success) query.court_id = params.court_id.toLowerCase();
  else if (supplied(params.court_id)) filterError ||= "Select a valid court.";
  if (typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page)) query.page = params.page;
  else if (supplied(params.page)) filterError ||= "Enter a valid page number.";
  if (typeof params.limit === "string" && /^(?:[1-9]\d?|100)$/.test(params.limit)) query.limit = params.limit;
  else if (supplied(params.limit)) filterError ||= "Enter a page size between 1 and 100.";
  if (query.from && query.to && query.to < query.from) filterError ||= "Choose an end date on or after the start date.";
  return { query, filterError };
}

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
export const updateHoursSchema = z.strictObject(hoursFields).partial().extend({ expected_updated_at: z.iso.datetime({ precision: 3 }) }).superRefine(checkHours);
const exceptionFields = {
  court_id: venueIdSchema.nullable(),
  exception_date: adminDate,
  exception_type: z.enum(["closed", "modified_hours", "blocked"]),
  open_time: time.optional(),
  close_time: time.optional(),
  reason: note.refine((value) => !value.includes("\0"), "Enter a valid internal note.").nullable(),
};
export const exceptionSchema = z.strictObject(exceptionFields).superRefine((value, context) => {
  if (value.exception_type === "closed") {
    for (const field of ["open_time", "close_time"]) {
      if (value[field]) context.addIssue({ code: "custom", path: [field], message: "A full-day closure has no times." });
    }
    return;
  }
  if (!value.open_time) context.addIssue({ code: "custom", path: ["open_time"], message: "Enter a start time." });
  if (!value.close_time) context.addIssue({ code: "custom", path: ["close_time"], message: "Enter an end time." });
  if (value.open_time && value.close_time && value.open_time >= value.close_time) {
    context.addIssue({ code: "custom", path: ["close_time"], message: "Enter an end time after the start time." });
  }
});
export const exceptionPatchSchema = z.strictObject(exceptionFields).partial().extend({
  expected_updated_at: z.iso.datetime({ precision: 3 }),
}).refine((value) => Object.keys(value).length > 1, "Change at least one field.");

const selectionFields = {
  court_ids: z.array(venueIdSchema).min(1, "Select at least one court.").max(8),
  slot_date: adminDate,
  slot_start_times: z.array(time).min(1, "Select a time range.").max(12),
};
const adminSelectionSchema = z.strictObject(selectionFields);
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
export const cancelAdminBookingSchema = z.strictObject({ reason: note.refine((value) => !value.includes("\0"), "Enter a valid reason.") });
export const bookingStatuses = ["pending_payment", "confirmed", "completed", "cancelled", "expired", "walk_in"];

export function bookingFilterOptions(group, type) {
  const types = group === "live_holds" ? ["online"] : ["online", "walk_in"];
  const statuses = bookingStatuses.filter(status => {
    if (group === "live_holds") return false;
    if (group === "booked_sessions" && !["confirmed", "completed", "walk_in"].includes(status)) return false;
    if (type === "walk_in") return ["cancelled", "completed", "walk_in"].includes(status);
    if (type === "online") return status !== "walk_in";
    return true;
  });
  return { types, statuses };
}

export function bookingFilters(params) {
  const query = {};
  const choices = ["booked_sessions", "live_holds", "all"];
  const group = params.group || "all";
  const invalid = () => ({ query, filterError: "Check the booking filters or clear them to start again." });
  if (!choices.includes(group)) return invalid();
  if (group !== "all") query.group = group;
  for (const [key, validator] of Object.entries({
    from: adminDate, to: adminDate, court_id: venueIdSchema,
    page: z.string().regex(/^[1-9]\d{0,5}$/), limit: z.string().regex(/^(?:[1-9]\d?|100)$/),
    status: z.enum(bookingStatuses), booking_type: z.enum(["online", "walk_in"]),
  })) {
    if (params[key] === undefined || params[key] === "") continue;
    if (!validator.safeParse(params[key]).success) return invalid();
    query[key] = params[key];
  }
  if (query.from && query.to && query.to < query.from) {
    return { query, filterError: "Choose an end date on or after the start date." };
  }
  const { types, statuses } = bookingFilterOptions(group, query.booking_type);
  if (query.booking_type && !types.includes(query.booking_type)) return invalid();
  if (query.status && !statuses.includes(query.status)) return invalid();
  return { query, filterError: "" };
}
