import assert from "node:assert/strict";
import test from "node:test";
import { getOperationalRange, getOperationalSlots } from "../src/lib/adminSlotSelection.js";
import { buildDateWindow, getPaymentReceiptDetails } from "../src/lib/bookingEngine.js";
import { bookingFilterOptions, bookingFilters, cancelAdminBookingSchema, courtPatchSchema, exceptionPatchSchema, exceptionSchema, getScheduleFilters } from "../src/lib/schemas/admin-operations.js";
import { exceptionChanges, exceptionDraft, exceptionInput, rebaseExceptionDraft } from "../src/lib/dateExceptions.js";
import { normalizeCourt } from "../src/lib/normalizers.js";

test("admin range requires contiguous available slots of the same interval on all courts", () => {
  const slot = (start_time, end_time, status = "available") => ({ start_time, end_time, status });
  const courts = [
    { court_id: "a", slots: [slot("09:00", "10:00"), slot("10:00", "11:00"), slot("11:00", "12:00")] },
    { court_id: "b", slots: [slot("09:00", "10:00"), slot("10:00", "10:30"), slot("11:00", "12:00", "pending")] },
  ];
  const shared = getOperationalSlots(courts, ["a", "b"]);
  assert.deepEqual(getOperationalRange(shared, "09:00").map(({ end_time }) => end_time), ["10:00"]);
  assert.deepEqual(getOperationalRange(shared, "10:00"), []);
  assert.deepEqual(getOperationalRange(shared, "11:00"), []);
});

test("cancellation requires a reason and cannot supply a client-calculated credit", () => {
  assert.deepEqual(cancelAdminBookingSchema.parse({ reason: " Facility closure " }), { reason: "Facility closure" });
  for (const input of [{}, { reason: " " }, { reason: "x".repeat(501) }, { reason: "Closure", credit_amount: 500 }]) {
    assert.equal(cancelAdminBookingSchema.safeParse(input).success, false);
  }
});

test("customer date buttons include the API-provided last bookable date", () => {
  const days = buildDateWindow({ startDate: "2026-12-13", advanceBookingDays: 7, lastBookableDate: "2026-12-20" });
  assert.equal(days.length, 8);
  assert.equal(days.at(-1).iso, "2026-12-20");
});

test("a successful walk-in payment is presented as cash in the customer receipt", () => {
  const receipt = getPaymentReceiptDetails({ totalAmount: 500, creditsApplied: 0, taxAmount: 0, payments: [{ gateway: "cash", status: "success", amount: 500 }] });
  assert.equal(receipt.paymentModeLabel, "Payment Method: Cash");
  assert.equal(receipt.displayAmount, 500);
  assert.equal(receipt.upiAmount, 0);
});

test("daily exceptions preserve court, date and pagination query parameters", () => {
  const court_id = "aabbccdd-eeee-4fff-8888-123456789abc";
  const today = "2026-12-19";
  assert.deepEqual(getScheduleFilters({}, today), { query: { from: today }, filterError: "" });
  assert.deepEqual(getScheduleFilters({ from: "", court_id, page: "3", limit: "1" }, today), {
    query: { history: "1", court_id, page: "3", limit: "1" }, filterError: "",
  });
  assert.deepEqual(getScheduleFilters({ history: "1", court_id }, today).query, { history: "1", court_id });
  assert.deepEqual(getScheduleFilters({ from: "", to: "2026-12-18" }, today).query, { to: "2026-12-18", history: "1" });
  assert.deepEqual(getScheduleFilters({ from: "2026-12-18" }, today).query, { from: "2026-12-18" });
  assert.deepEqual(getScheduleFilters({ from: today, to: "2026-12-20", court_id }, today).query, { from: today, to: "2026-12-20", court_id });
  assert.equal(getScheduleFilters({ court_id: "invalid" }, today).filterError, "Select a valid court.");
  assert.match(getScheduleFilters({ from: "2026-12-20", to: today }, today).filterError, /end date/);
  assert.equal(getScheduleFilters({ page: "-1", limit: "101" }, today).query.limit, undefined);
  for (const params of [
    { from: "0000-01-01" }, { from: "bad date" }, { to: "2026-02-30" },
    { page: "-1" }, { limit: "101" }, { court_id: [court_id, court_id] },
  ]) assert.ok(getScheduleFilters(params, today).filterError);
});

test("exception drafts require explicit scope and send only changed fields", () => {
  const date = "2026-12-19";
  const row = { exception_date: date, court_id: null, exception_type: "blocked", open_time: "10:15", close_time: "10:45", reason: null };
  assert.equal(exceptionSchema.safeParse(exceptionInput(exceptionDraft(null, date))).success, false);
  const input = exceptionSchema.parse(exceptionInput(exceptionDraft(row, date)));
  assert.deepEqual(exceptionChanges(input, row), {});
  assert.deepEqual(exceptionChanges(exceptionInput({ ...exceptionDraft(row, date), exception_type: "closed" }), row), {
    exception_type: "closed",
  });
  assert.equal(exceptionSchema.safeParse({ ...input, exception_type: "closed" }).success, false);
  assert.equal(exceptionSchema.safeParse({ ...input, close_time: input.open_time }).success, false);
  assert.equal(exceptionSchema.safeParse({ ...input, reason: "Inspection\0note" }).success, false);
  assert.ok(exceptionPatchSchema.safeParse({ reason: "Inspection", expected_updated_at: "2026-12-19T09:00:00.000Z" }).success);
});

test("reviewing a stale exception keeps local changes and applies untouched values from the latest revision", () => {
  const original = { exception_date: "2026-12-19", court_id: null, exception_type: "blocked", open_time: "10:15", close_time: "10:45", reason: "Inspection" };
  const latest = { ...original, exception_date: "2026-12-20", exception_type: "closed", open_time: null, close_time: null };
  const draft = { ...exceptionDraft(original), close_time: "11:00" };
  const input = exceptionSchema.parse(exceptionInput(rebaseExceptionDraft(draft, original, latest)));
  assert.deepEqual(exceptionChanges(input, latest), { exception_type: "blocked", open_time: "10:15", close_time: "11:00" });
});

test("court patches validate nullable surfaces, revisions and partial updates", () => {
  const expected_updated_at = "2026-12-19T09:00:00.000Z";
  assert.deepEqual(courtPatchSchema.parse({ expected_updated_at, name: " Court " }), { expected_updated_at, name: "Court" });
  assert.ok(courtPatchSchema.safeParse({ expected_updated_at, surface_type: null }).success);
  assert.deepEqual(courtPatchSchema.shape.status.unwrap().options, ["active", "offline"]);
  for (const invalid of [
    { expected_updated_at }, { name: "No revision" }, { expected_updated_at, status: "closed" },
    { expected_updated_at, status: "offline", reason: "Closure" }, { expected_updated_at, status: "Offline" },
    { expected_updated_at, surface_type: " " }, { expected_updated_at, name: "x".repeat(101) },
    { expected_updated_at, cover_image_url: "url" },
    { expected_updated_at, name: "Court\0name" }, { expected_updated_at, surface_type: "\0" },
  ]) assert.equal(courtPatchSchema.safeParse(invalid).success, false);
  assert.equal(normalizeCourt({ id: "court", surface_type: null, updated_at: expected_updated_at }).updatedAt, expected_updated_at);
  assert.equal(normalizeCourt({ id: "court", surface_type: null }).updatedAt, undefined);
});

test("booking filters cover live holds, booked sessions and retired values", () => {
  assert.deepEqual(bookingFilters({}).query, {});
  assert.deepEqual(bookingFilters({ group: "booked_sessions" }).query, { group: "booked_sessions" });
  assert.ok(bookingFilters({ group: "active_blocks" }).filterError);
  assert.ok(bookingFilters({ booking_type: "admin_block" }).filterError);
  assert.ok(bookingFilters({ group: "live_holds", status: "confirmed" }).filterError);
  assert.ok(bookingFilters({ page: ["1", "2"] }).filterError);
  assert.ok(bookingFilters({ group: "all", booking_type: "walk_in", status: "confirmed" }).filterError);
  assert.deepEqual(bookingFilterOptions("live_holds", "").types, ["online"]);
  assert.deepEqual(bookingFilterOptions("all", "walk_in").statuses, ["completed", "cancelled", "walk_in"]);
});
