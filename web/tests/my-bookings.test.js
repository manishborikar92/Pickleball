import assert from "node:assert/strict";
import test from "node:test";
import { bookingApiQuery, lastBookingPage, myBookingsHref, parseMyBookingsQuery } from "../src/lib/schemas/my-bookings.js";
import { normalizeUserBookingsResponse } from "../src/lib/normalizers.js";

test("My Bookings parses pagination and status and builds the API and dashboard URLs", () => {
  assert.deepEqual(parseMyBookingsQuery(), { query: { page: 1, limit: 5, status: "" }, invalid: false });
  const { query, invalid } = parseMyBookingsQuery({ page: "3", limit: "20", status: "completed" });
  assert.equal(invalid, false);
  assert.equal(bookingApiQuery(query).toString(), "page=3&limit=20&status=completed");
  assert.equal(myBookingsHref(query), "/dashboard/bookings?page=3&limit=20&status=completed");
  assert.equal(myBookingsHref({ ...query, page: 1, status: "" }), "/dashboard/bookings?limit=20");
  assert.equal(bookingApiQuery({ page: 1, limit: 5, status: "" }).toString(), "page=1&limit=5");
});

test("My Bookings rejects malformed, repeated, unsupported and overflowing query values", () => {
  for (const page of ["0", "-1", "1.5", "1e2", "abc", "9007199254740992", ["1", "2"]]) {
    assert.deepEqual(parseMyBookingsQuery({ page, status: "walk_in", limit: "10" }), {
      query: { page: 1, status: "walk_in", limit: 10 }, invalid: true,
    });
  }
  for (const limit of ["0", "101", "5.5", ["5", "10"]]) {
    assert.equal(parseMyBookingsQuery({ limit }).query.limit, 5);
    assert.equal(parseMyBookingsQuery({ limit }).invalid, true);
  }
  for (const status of ["admin_block", "expired", "unknown", ["confirmed", "cancelled"]]) {
    assert.deepEqual(parseMyBookingsQuery({ status }), { query: { page: 1, limit: 5, status: "" }, invalid: true });
  }
  assert.equal(parseMyBookingsQuery({ limit: "17" }).query.limit, 17);
  assert.equal(lastBookingPage({ total: 23, limit: 5 }), 5);
  assert.equal(lastBookingPage({ total: 20, limit: 5 }), 4);
  assert.equal(lastBookingPage({ total: 0, limit: 5 }), 1);
});

test("My Bookings normalizes a paginated envelope and preserves the server total", () => {
  const booking = { id: "booking-1", court_names: ["Court 1"], venue: null, slot_date: "2026-06-25", session_start_time: "09:00", session_end_time: "10:00", total_amount: 500, status: "completed", has_review: false };
  const pagination = { page: 5, limit: 5, total: 21 };
  const result = normalizeUserBookingsResponse({ success: true, data: [booking], meta: { pagination } }, { page: 5, limit: 5 });
  assert.deepEqual(result.pagination, pagination);
  assert.equal(result.bookings[0].id, booking.id);
  assert.equal(result.bookings[0].totalAmount, 500);
  for (const status of ["pending_payment", "expired", "confirmed", "walk_in", "cancelled"]) {
    const response = normalizeUserBookingsResponse({ success: true, data: [{ ...booking, status }], meta: { pagination } }, { page: 5, limit: 5 });
    assert.equal(response.bookings[0].status, status);
  }
  assert.deepEqual(normalizeUserBookingsResponse({ success: true, data: [], meta: { pagination: { page: 8, limit: 5, total: 0 } } }, { page: 8, limit: 5 }), { bookings: [], pagination: { page: 8, limit: 5, total: 0 } });
  for (const malformed of [null, {}, { success: true, data: [] },
    { success: true, data: [], meta: { pagination: { page: 0, limit: 5, total: 0 } } },
    { success: true, data: [], meta: { pagination: { page: 1, limit: 5, total: -1 } } },
    { success: true, data: [], meta: { pagination: { page: 1, limit: 101, total: 0 } } },
    { success: true, data: [], meta: { pagination: { page: 2, limit: 5, total: 0 } } },
    { success: true, data: [], meta: { pagination: { page: 1, limit: 10, total: 0 } } },
    { success: true, data: [booking], meta: { pagination: { page: 1, limit: 5, total: 0 } } },
    { success: true, data: [booking], meta: { pagination: { page: 1, limit: 5, total: 5 } } },
    { success: true, data: [], meta: { pagination: { page: 1, limit: 5, total: 5 } } },
    { success: false, data: [], meta: { pagination: { page: 1, limit: 5, total: 0 } } },
  ]) {
    assert.throws(() => normalizeUserBookingsResponse(malformed, { page: 1, limit: 5 }), /Invalid booking pagination data/);
  }
  for (const row of [null, { ...booking, id: undefined }, { ...booking, status: 1 }, { ...booking, venue: { name: {} } }, { ...booking, has_review: "false" }]) {
    assert.throws(() => normalizeUserBookingsResponse({ success: true, data: [row], meta: { pagination } }, { page: 5, limit: 5 }), /Invalid booking summary data/);
  }
});
