import assert from "node:assert/strict";
import test from "node:test";

import {
  canAccessRoute,
  routeAccess,
} from "../src/lib/rbac.js";
import { safeNext } from "../src/lib/safeNext.js";
import { getSetCookieHeader } from "../src/lib/httpHeaders.js";
import { exchangeRefreshToken, setRefreshedCookies } from "../src/lib/auth.js";
import { COOKIE_NAMES } from "../src/config/auth.config.js";
import { formatTime12Hour } from "../src/lib/formatters.js";
import {
  nameSchema,
  phoneSchema,
  otpSchema,
  reviewSchema,
  couponSchema,
} from "../src/lib/schemas/index.js";
import {
  buildDateWindow,
  formatCountdown,
  getPaymentReceiptDetails,
  getCheckoutBreakdown,
  getRemainingSeconds,
  getSharedAvailableSlotTimes,
  reduceSlotClick,
  summarizeCourtSlots,
  getLatestPayment,
} from "../src/lib/bookingEngine.js";
import {
  buildBookingSelectionPayload,
  normalizeAvailabilityResponse,
  normalizePricePreviewResponse,
  normalizeBooking,
  normalizeBookingDetailResponse,
  normalizeHoldResponse,
  normalizePaymentInitiationResponse,
} from "../src/lib/normalizers.js";
import { createBookingHold, confirmHeldBooking, runCheckout, waitForPaymentOrder } from "../src/lib/services/checkout.js";

test("route access uses permissions supplied by the verified API session", () => {
  assert.equal(canAccessRoute("/admin/pricing", ["edit_pricing"]), true);
  assert.equal(canAccessRoute("/admin/pricing", ["manage_bookings"]), false);
  assert.equal(canAccessRoute("/dashboard", ["view_own_bookings"]), true);
  assert.equal(routeAccess["/admin/pricing"].permission, "edit_pricing");
  assert.equal(canAccessRoute("/admin/pricing", "super_admin"), false);
});

test("canAccessRoute fails closed for unmapped protected paths", () => {
  assert.equal(canAccessRoute("/admin/settings", ["manage_bookings"]), false);
  assert.equal(canAccessRoute("/admin/unknown", ["manage_venues"]), false);
  assert.equal(canAccessRoute("/dashboard/secret", ["view_own_bookings"]), false);
  assert.equal(canAccessRoute("/admin/notifications", ["manage_venues"]), true);
  assert.equal(canAccessRoute("/admin/users", ["issue_credits"]), false);
  assert.equal(canAccessRoute("/admin/notifications", ["manage_bookings"]), true);
  assert.equal(canAccessRoute("/admin/bookings", ["walk_in_entry"]), true);
  assert.equal(canAccessRoute("/about", []), true);
});

test("safeNext rejects open-redirect payloads (HI-8)", () => {
  assert.equal(safeNext("/dashboard/overview"), "/dashboard/overview");
  assert.equal(safeNext("/dashboard/bookings?page=2&status=completed"), "/dashboard/bookings?page=2&status=completed");
  assert.equal(safeNext("//evil.com", "/admin/overview"), "/admin/overview");
  assert.equal(safeNext("/\\evil.com", "/admin/overview"), "/admin/overview");
  for (const target of ["/\n/evil.com", "/\r/evil.com", "/\t\\evil.com"]) {
    assert.equal(safeNext(target, "/dashboard/overview"), "/dashboard/overview");
  }
  assert.equal(safeNext("https://evil.com", "/admin/overview"), "/admin/overview");
  assert.equal(safeNext("", "/fallback"), "/fallback");
  assert.equal(safeNext(null, "/fallback"), "/fallback");
  assert.equal(safeNext(undefined), "/");
});

test("Set-Cookie extraction supports server Headers implementations", () => {
  assert.equal(
    getSetCookieHeader({ getSetCookie: () => ["pb_refresh_token=rotated; HttpOnly"] }),
    "pb_refresh_token=rotated; HttpOnly",
  );
  assert.equal(
    getSetCookieHeader({ get: (name) => name === "set-cookie" ? "pb_refresh_token=fallback; HttpOnly" : null }),
    "pb_refresh_token=fallback; HttpOnly",
  );
});

test("refresh exchange persists only a real successor with the same security policy", async (t) => {
  let rotated = true;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.equal(options.headers.Cookie, `${COOKIE_NAMES.REFRESH_TOKEN}=previous`);
    return new Response(JSON.stringify({ data: { access_token: "access", user: { role: "manager", onboarding_complete: true } } }), {
      headers: rotated ? { "Set-Cookie": `${COOKIE_NAMES.REFRESH_TOKEN}=successor; HttpOnly` } : {},
    });
  });
  const writes = [];
  const store = { set: (...args) => writes.push(args), delete: () => {} };
  const tokens = await exchangeRefreshToken("previous");
  setRefreshedCookies(store, tokens);
  assert.equal(writes.find(([name]) => name === COOKIE_NAMES.REFRESH_TOKEN)[1], "successor");
  assert.equal(writes.find(([name]) => name === COOKIE_NAMES.ADMIN_ROLE)[2].sameSite, "strict");
  assert.ok(writes.every(([, , options]) => options.httpOnly));
  writes.length = 0;
  rotated = false;
  const grace = await exchangeRefreshToken("previous");
  assert.equal(grace.refreshToken, "previous");
  setRefreshedCookies(store, grace);
  assert.equal(writes.some(([name]) => name === COOKIE_NAMES.REFRESH_TOKEN), false);
});

test("shared schemas normalize customer auth inputs (ADR-W003)", () => {
  // Same normalized outputs the former validation.js produced — one source now.
  assert.equal(nameSchema.parse(" Asha  Mehta "), "Asha Mehta");
  assert.equal(phoneSchema.parse("98765 43210"), "+919876543210");
  assert.equal(phoneSchema.parse("919876543210"), "+919876543210");
  assert.equal(otpSchema.safeParse("12345").success, false);
  assert.equal(otpSchema.safeParse("123456").success, true);
  assert.equal(nameSchema.safeParse("A").success, false);
});

test("date window respects configured advance booking days", () => {
  const days = buildDateWindow({
    startDate: "2026-05-13",
    advanceBookingDays: 4,
  });

  assert.equal(days.length, 4);
  assert.equal(days[0].iso, "2026-05-13");
  assert.equal(days[3].iso, "2026-05-16");
});

test("formatTime12Hour formats 24-hour time strings into 12-hour format with AM/PM", () => {
  assert.equal(formatTime12Hour("00:00"), "12:00 AM");
  assert.equal(formatTime12Hour("07:00"), "7:00 AM");
  assert.equal(formatTime12Hour("09:30"), "9:30 AM");
  assert.equal(formatTime12Hour("12:00"), "12:00 PM");
  assert.equal(formatTime12Hour("13:00"), "1:00 PM");
  assert.equal(formatTime12Hour("15:30"), "3:30 PM");
  assert.equal(formatTime12Hour("18:00"), "6:00 PM");
  assert.equal(formatTime12Hour("23:30"), "11:30 PM");
  assert.equal(formatTime12Hour("24:00"), "12:00 AM");
  assert.equal(formatTime12Hour("07:30:00"), "7:30 AM");
  assert.equal(formatTime12Hour("1:00 PM"), "1:00 PM");
  assert.equal(formatTime12Hour("invalid"), "invalid");
  assert.equal(formatTime12Hour(null), "");
});

test("booking API normalization maps server availability and price preview shapes", () => {
  const availability = normalizeAvailabilityResponse({
    date: "2026-06-18",
    booking_window: { today: "2026-06-17", last_bookable_date: "2026-06-23" },
    venue_closed: false,
    courts: [{
      court_id: "court-1",
      court_name: "Court 1",
      environment: "outdoor",
      slot_duration_mins: 60,
      schedule: { status: "modified_hours", effective_hours: { open_time: "09:00", close_time: "10:00" }, unavailable_reason: null },
      slots: [{ start_time: "09:00", end_time: "10:00", status: "available", unit_price: 500 }],
    }],
  });

  assert.equal(availability.date, "2026-06-18");
  assert.equal(availability.venueClosed, false);
  const [court] = availability.courts;
  assert.equal(court.courtId, "court-1");
  assert.deepEqual(court.schedule, {
    status: "modified_hours", effectiveHours: { openTime: "09:00", closeTime: "10:00" }, unavailableReason: null,
  });
  assert.equal(court.slots[0].startTime, "09:00");
  assert.equal(court.slots[0].price, 500);

  const quote = normalizePricePreviewResponse({
    price_breakdown: {
      units: [
        { court_id: "court-1", court_name: "Court 1", slot_start_time: "09:00", slot_end_time: "10:00", unit_price: 500 },
        { court_id: "court-1", court_name: "Court 1", slot_start_time: "10:00", slot_end_time: "11:00", unit_price: 500 },
      ],
      subtotal: 1000,
      coupon_discount: 50,
      tax: 0,
      total: 950,
    },
  });

  assert.equal(quote.totalAmount, 950);
  assert.equal(quote.discountAmount, 50);
  assert.deepEqual(quote.breakdown, [{ label: "Court 1", amount: 1000, slotCount: 2 }]);
});

test("booking selection payload requires courts to share one slot range", () => {
  const result = buildBookingSelectionPayload({
    venueId: "venue-1",
    selectedDate: "2026-06-18",
    selectedCourtsData: [
      {
        courtId: "court-1",
        slots: [
          { startTime: "09:00", endTime: "10:00" },
          { startTime: "10:00", endTime: "11:00" },
        ],
      },
      {
        courtId: "court-2",
        slots: [
          { startTime: "09:00", endTime: "10:00" },
          { startTime: "10:00", endTime: "11:00" },
        ],
      },
    ],
    couponCode: "first10",
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.value.slot_start_times, ["09:00", "10:00"]);
  assert.equal(result.value.coupon_code, "FIRST10");

  const mismatch = buildBookingSelectionPayload({
    venueId: "venue-1",
    selectedDate: "2026-06-18",
    selectedCourtsData: [
      { courtId: "court-1", slots: [{ startTime: "09:00", endTime: "10:00" }] },
      { courtId: "court-2", slots: [{ startTime: "10:00", endTime: "11:00" }] },
    ],
  });

  assert.equal(mismatch.ok, false);
});

test("reviewSchema requires a rating but keeps the comment optional", () => {
  assert.equal(reviewSchema.safeParse({ rating: 0 }).success, false);
  assert.deepEqual(reviewSchema.parse({ rating: 5, comment: " Great court " }), {
    rating: 5,
    comment: "Great court",
  });
  // Coerces string ratings from form data and defaults an absent comment to "".
  assert.deepEqual(reviewSchema.parse({ rating: "4" }), { rating: 4, comment: "" });
});

test("couponSchema is format-only before server preview applies it", () => {
  assert.equal(couponSchema.parse(" first50 "), "FIRST50");
  assert.equal(couponSchema.safeParse("bad coupon").success, false);
  assert.equal(couponSchema.safeParse("").success, false);
});

test("getLatestPayment returns the most recent payment by createdAt", () => {
  assert.equal(getLatestPayment(null), null);
  assert.equal(getLatestPayment({ payments: [] }), null);

  const booking = {
    payments: [
      { id: "p1", status: "failed", createdAt: "2026-06-29T10:00:00.000Z" },
      { id: "p2", status: "initiated", createdAt: "2026-06-29T10:05:00.000Z" },
    ],
  };
  // Latest by createdAt wins regardless of array order.
  assert.equal(getLatestPayment(booking).id, "p2");
  assert.equal(getLatestPayment({ payments: [...booking.payments].reverse() }).id, "p2");
});

test("getPaymentReceiptDetails correctly handles wallet-only checkouts", () => {
  const booking = {
    totalAmount: 590,
    taxAmount: 0,
    creditsApplied: 590,
  };
  const result = getPaymentReceiptDetails(booking);
  assert.equal(result.isWalletOnly, true);
  assert.equal(result.isMixed, false);
  assert.equal(result.paymentModeLabel, "Payment Method: Wallet Credits");
  assert.equal(result.displayAmount, 590);
});

test("getPaymentReceiptDetails correctly handles UPI-only checkouts", () => {
  const booking = {
    totalAmount: 590,
    taxAmount: 0,
    creditsApplied: 0,
  };
  const result = getPaymentReceiptDetails(booking);
  assert.equal(result.isWalletOnly, false);
  assert.equal(result.isMixed, false);
  assert.equal(result.paymentModeLabel, "Payment Method: UPI");
  assert.equal(result.displayAmount, 590);
});

test("getPaymentReceiptDetails correctly handles mixed Wallet + UPI checkouts", () => {
  const booking = {
    totalAmount: 590,
    taxAmount: 0,
    creditsApplied: 100,
  };
  const result = getPaymentReceiptDetails(booking);
  assert.equal(result.isWalletOnly, false);
  assert.equal(result.isMixed, true);
  assert.equal(result.paymentModeLabel, "Payment Method: UPI + Wallet");
  assert.equal(result.upiAmount, 490);
  assert.equal(result.creditsApplied, 100);
});

test("normalizeBooking maps summary list fields and formats display values", () => {
  const rawBooking = {
    id: "booking-123",
    status: "confirmed",
    total_amount: "500.00",
    slot_date: "2026-06-18",
    session_start_time: "09:00",
    session_end_time: "10:00",
    court_names: ["Court A"],
    venue: { name: "Venue A" },
  };

  const normalized = normalizeBooking(rawBooking, { isDetail: false });
  assert.equal(normalized.id, "booking-123");
  assert.equal(normalized.status, "confirmed");
  assert.equal(normalized.totalAmount, 500);
  assert.deepEqual(normalized.courtNames, ["Court A"]);
  assert.equal(normalized.venueName, "Venue A");
  assert.equal(normalized.slotDate, "2026-06-18");
  assert.equal(normalized.time, "9:00 AM - 10:00 AM");
});

test("normalizeBookingDetailResponse enriches venue configuration and parses decimals", () => {
  const rawBooking = {
    id: "booking-123",
    status: "confirmed",
    total_amount: "500.00",
    credits_applied: "100.00",
    court_names: ["Court A"],
    slot_date: "2026-06-18",
    session_start_time: "09:00",
    session_end_time: "10:00",
    venue: {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Besa, Nagpur",
      slug: "besa-nagpur",
      address: "Besa Road",
    },
    slots: [
      {
        id: "slot-1",
        slot_date: "2026-06-18",
        slot_start_time: "09:00",
        slot_end_time: "10:00",
        unit_price: "250.00",
      }
    ],
    payments: [
      {
        id: "pay-1",
        amount: "400.00",
        status: "success",
      }
    ]
  };

  const detailed = normalizeBookingDetailResponse(rawBooking);
  assert.equal(detailed.id, "booking-123");
  assert.equal(detailed.totalAmount, 500);
  assert.equal(detailed.creditsApplied, 100);

  // Verify configuration enrichment
  assert.equal(detailed.venue.brandName, "Baseline Arena"); // From config
  assert.equal(detailed.venue.address, "Besa Road"); // From DB
  assert.equal(detailed.venue.googleMapsLink, "https://maps.app.goo.gl/18jsuTs2SrhpvGnz8"); // From config
  assert.deepEqual(detailed.venue.location, { lat: 21.085109, lng: 79.085931 }); // From config

  // Unsupported venue does not receive the launch venue coordinates.
  const rawBookingWithCoords = {
    ...rawBooking,
    venue: {
      ...rawBooking.venue,
      slug: "other-venue",
    }
  };
  const detailedWithCoords = normalizeBookingDetailResponse(rawBookingWithCoords);
  assert.equal(detailedWithCoords.venue.location, null);

  // Verify slots mapping
  assert.equal(detailed.slots[0].id, "slot-1");
  assert.equal(detailed.slots[0].unitPrice, 250);

  // Verify payments mapping
  assert.equal(detailed.payments[0].id, "pay-1");
  assert.equal(detailed.payments[0].amount, 400);
});

test("normalizeBooking aggregates multiple courts for summary list payloads using court_names", () => {
  const rawSummaryBooking = {
    id: "booking-123",
    status: "confirmed",
    total_amount: 1500,
    slot_date: "2026-06-25",
    session_start_time: "09:00",
    session_end_time: "10:00",
    court_names: ["Court 1", "Court 2"],
    venue: { id: "venue-1", name: "Venue A", slug: "venue-a" },
  };

  const normalized = normalizeBooking(rawSummaryBooking, { isDetail: false });
  assert.deepEqual(normalized.courtNames, ["Court 1", "Court 2"]);
  // Summary rows surface the venue slug so the dashboard "Book Again" CTA can
  // link to /venues/{slug}/book.
  assert.equal(normalized.venueSlug, "venue-a");
});

test("normalizeBookingDetailResponse trusts court_names if present in detailed response", () => {
  const rawDetailBooking = {
    id: "booking-123",
    status: "confirmed",
    total_amount: 1500,
    slot_date: "2026-06-25",
    session_start_time: "09:00",
    session_end_time: "10:00",
    venue: { id: "venue-1", name: "Venue A" },
    court_names: ["Court 1", "Court 2"],
    slots: [
      { id: "s-1", court: { id: "c-2", name: "Court 2" } },
      { id: "s-2", court: { id: "c-1", name: "Court 1" } },
    ],
  };

  const normalized = normalizeBookingDetailResponse(rawDetailBooking);
  assert.deepEqual(normalized.courtNames, ["Court 1", "Court 2"]);
});

test("normalizeBookingDetailResponse rejects missing canonical court names", () => {
  const rawDetailBooking = {
    id: "booking-123",
    status: "confirmed",
    total_amount: 1500,
    slot_date: "2026-06-25",
    session_start_time: "09:00",
    session_end_time: "10:00",
    venue: { id: "venue-1", name: "Venue A" },
    slots: [
      { id: "s-1", court: { id: "c-2", name: "Court 2" } },
      { id: "s-2", court: { id: "c-1", name: "Court 1" } },
    ],
  };

  assert.throws(() => normalizeBookingDetailResponse(rawDetailBooking), /Invalid booking data/);
});

test("resolveBookingResult resolves statuses and handles session validation", async () => {
  const { resolveBookingResult } = await import("../src/lib/services/bookingStatus.js");

  // 1. Unauthorized if session is empty
  const res1 = await resolveBookingResult("booking-123", null);
  assert.equal(res1.status, "unauthorized");


  // 2. Success state when status is confirmed
  const mockBooking = {
    id: "booking-123",
    status: "confirmed",
    totalAmount: 500,
    creditsApplied: 0,
    taxAmount: 0,
    discountAmount: 0,
    slotDate: "2026-06-29",
    sessionStartTime: "08:00",
    sessionEndTime: "09:00",
    venue: { id: "00000000-0000-4000-8000-000000000001", name: "Besa, Nagpur", slug: "besa-nagpur" },
    slots: [],
    payments: [],
  };
  const mockGetBooking = async () => mockBooking;

  const res3 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetBooking });
  assert.equal(res3.status, "success");
  assert.equal(res3.booking.id, "booking-123");
  assert.equal(res3.receipt.upiAmount, 500);

  // 4. Pending state when status is pending_payment and not expired
  const mockPendingBooking = {
    ...mockBooking,
    status: "pending_payment",
    expiresAt: new Date(Date.now() + 600000).toISOString(), // 10 minutes in future
  };
  const mockGetPending = async () => mockPendingBooking;
  const res4 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetPending });
  assert.equal(res4.status, "pending");

  // 5. Expired state when status is pending_payment and expired
  const mockExpiredBooking = {
    ...mockBooking,
    status: "pending_payment",
    expiresAt: new Date(Date.now() - 10000).toISOString(), // expired 10s ago
  };
  const mockGetExpired = async () => mockExpiredBooking;
  const res5 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetExpired });
  assert.equal(res5.status, "expired");

  // 6. Cancelled state
  const mockCancelledBooking = {
    ...mockBooking,
    status: "cancelled",
  };
  const mockGetCancelled = async () => mockCancelledBooking;
  const res6 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetCancelled });
  assert.equal(res6.status, "cancelled");

  // 7. Handles API failure mapping
  const mockGetFail = async () => {
    throw Object.assign(new Error("Booking not found"), { code: "not_found" });
  };
  const res7 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetFail });
  assert.equal(res7.status, "error");
  assert.equal(res7.errorType, "notFound");

  // 8. Failed state: pending_payment booking whose latest payment failed (hold not expired)
  const mockFailedPaymentBooking = {
    ...mockBooking,
    status: "pending_payment",
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    payments: [
      { id: "pay-1", status: "failed", createdAt: "2026-06-29T10:00:00.000Z" },
    ],
  };
  const mockGetFailedPayment = async () => mockFailedPaymentBooking;
  const res8 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetFailedPayment });
  assert.equal(res8.status, "failed");

  // 9. An older failed payment superseded by a newer initiated one → still pending
  const mockRetriedBooking = {
    ...mockBooking,
    status: "pending_payment",
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    payments: [
      { id: "pay-1", status: "failed", createdAt: "2026-06-29T10:00:00.000Z" },
      { id: "pay-2", status: "initiated", createdAt: "2026-06-29T10:05:00.000Z" },
    ],
  };
  const mockGetRetried = async () => mockRetriedBooking;
  const res9 = await resolveBookingResult("booking-123", { user: { id: "u-1" } }, { getBooking: mockGetRetried });
  assert.equal(res9.status, "pending");
});

test("resolveBookingResult branches on typed error.code, not message strings (ME-1)", async () => {
  const { resolveBookingResult } = await import("../src/lib/services/bookingStatus.js");
  const session = { user: { id: "u-1" } };

  // A forbidden ApiError (opaque message) must still map to "forbidden" via code.
  const forbidden = async () => { const e = new Error("Nope"); e.code = "forbidden"; throw e; };
  const rf = await resolveBookingResult("b", session, { getBooking: forbidden });
  assert.equal(rf.status, "forbidden");

  // A not_found code maps to the notFound error type regardless of message text.
  const missing = async () => { const e = new Error("gone"); e.code = "not_found"; throw e; };
  const rn = await resolveBookingResult("b", session, { getBooking: missing });
  assert.equal(rn.status, "error");
  assert.equal(rn.errorType, "notFound");

  // An unauthorized code maps to forbidden (the page shows a sign-in prompt).
  const unauth = async () => { const e = new Error("x"); e.code = "unauthorized"; throw e; };
  const ru = await resolveBookingResult("b", session, { getBooking: unauth });
  assert.equal(ru.status, "forbidden");
});


test("normalizeHoldResponse maps snake_case hold fields to camelCase (ME-2)", () => {
  const hold = normalizeHoldResponse({
    booking_id: "bk-1",
    status: "pending_payment",
    expires_at: "2026-06-29T10:10:00.000Z",
    court_count: 2,
    slot_unit_count: 4,
    session_start_time: "09:00",
    session_end_time: "11:00",
    session_duration_mins: 120,
  });
  assert.equal(hold.bookingId, "bk-1");
  assert.equal(hold.expiresAt, "2026-06-29T10:10:00.000Z");
  assert.equal(hold.courtCount, 2);
  assert.equal(hold.sessionDurationMins, 120);
});

test("normalizePaymentInitiationResponse discriminates confirmed vs checkout (ME-2/HI-13)", () => {
  assert.equal(normalizePaymentInitiationResponse({ type: "wallet_only", booking_id: "b" }).kind, "confirmed");
  assert.equal(normalizePaymentInitiationResponse({ type: "already_confirmed", booking_id: "b" }).kind, "confirmed");

  const checkout = normalizePaymentInitiationResponse({
    type: "razorpay",
    booking_id: "b",
    razorpay_order_id: "order_9",
    key_id: "rzp_test_example", payment_id: "p", amount_minor: 10000, currency: "INR",
  });
  assert.equal(checkout.kind, "checkout");
  assert.equal(checkout.orderId, "order_9");
  assert.equal(checkout.amountMinor, 10000);
  assert.deepEqual(normalizePaymentInitiationResponse({
    type: "order_pending", booking_id: "b", payment_id: "p", expires_at: "2027-01-01T00:00:00Z",
  }), { kind: "order_pending", bookingId: "b", paymentId: "p", expiresAt: "2027-01-01T00:00:00Z" });
  assert.equal(normalizePaymentInitiationResponse({type:"payment_pending"}).kind, "payment_pending");
  assert.equal(normalizePaymentInitiationResponse({type:"razorpay"}).kind, "error");
});

test("createBookingHold resolves the normalized hold with bookingId and expiresAt (hold-first)", async () => {
  const calls = [];
  const hold = await createBookingHold(
    {
      createHold: async (sel) => {
        calls.push(["hold", sel]);
        return { bookingId: "bk-1", expiresAt: "2026-07-19T10:10:00.000Z", status: "pending_payment" };
      },
    },
    { selection: { venue_id: "v" } },
  );
  assert.equal(hold.bookingId, "bk-1");
  assert.equal(hold.expiresAt, "2026-07-19T10:10:00.000Z");
  assert.deepEqual(calls, [["hold", { venue_id: "v" }]]);
});

test("createBookingHold throws hold_failed when the hold has no bookingId", async () => {
  await assert.rejects(
    () => createBookingHold(
      { createHold: async () => ({ bookingId: null }) },
      { selection: {} },
    ),
    /Could not restore the booking hold/,
  );
});

test("createBookingHold throws hold_failed when expiresAt is missing or invalid", async () => {
  await assert.rejects(
    () => createBookingHold(
      { createHold: async () => ({ bookingId: "bk-1", expiresAt: "" }) },
      { selection: {} },
    ),
    /Could not restore the booking hold/,
  );
  await assert.rejects(
    () => createBookingHold(
      { createHold: async () => ({ bookingId: "bk-1", expiresAt: "not-a-date" }) },
      { selection: {} },
    ),
    /Could not restore the booking hold/,
  );
});

test("confirmHeldBooking returns a confirmed result for a wallet-only payment (HI-13)", async () => {
  const calls = [];
  const result = await confirmHeldBooking(
    {
      acceptWaiver: async (id) => { calls.push(["waiver", id]); },
      initiatePayment: async (id, opts) => { calls.push(["pay", id, opts]); return { kind: "confirmed" }; },
    },
    { bookingId: "bk-1", useWalletCredits: true },
  );
  assert.deepEqual(result, { kind: "confirmed", bookingId: "bk-1" });
  // Enforces the ordered sequence waiver → pay on the already-held booking.
  assert.deepEqual(calls, [["waiver", "bk-1"], ["pay", "bk-1", { useWalletCredits: true }]]);
});

test("confirmHeldBooking returns Checkout details for a gateway payment (HI-13)", async () => {
  const result = await confirmHeldBooking(
    {
      acceptWaiver: async () => {},
      initiatePayment: async () => ({ kind: "checkout", orderId: "order_Example" }),
    },
    { bookingId: "bk-2" },
  );
  assert.equal(result.kind, "checkout");
  assert.equal(result.bookingId, "bk-2");
  assert.equal(result.orderId, "order_Example");
});

test("confirmHeldBooking rejects without a bookingId and never calls the backend", async () => {
  let called = false;
  await assert.rejects(
    () => confirmHeldBooking(
      {
        acceptWaiver: async () => { called = true; },
        initiatePayment: async () => { called = true; },
      },
      { bookingId: "" },
    ),
    /Missing booking reference/,
  );
  assert.equal(called, false);
});

test("confirmHeldBooking throws payment_init_failed when initiation returns neither kind", async () => {
  await assert.rejects(
    () => confirmHeldBooking(
      {
        acceptWaiver: async () => {},
        initiatePayment: async () => ({ kind: "error" }),
      },
      { bookingId: "bk-3" },
    ),
    /Payment could not be started/,
  );
});

test("runCheckout commits hold → waiver → pay in order and threads expiresAt (commit-on-confirm)", async () => {
  const calls = [];
  const result = await runCheckout(
    {
      createHold: async (sel) => {
        calls.push(["hold", sel]);
        return { bookingId: "bk-9", expiresAt: "2026-07-19T10:10:00.000Z" };
      },
      acceptWaiver: async (id) => { calls.push(["waiver", id]); },
      initiatePayment: async (id, opts) => {
        calls.push(["pay", id, opts]);
        return { kind: "checkout", orderId: "order_Example" };
      },
    },
    { selection: { venue_id: "v" }, useWalletCredits: true },
  );
  assert.deepEqual(calls.map((c) => c[0]), ["hold", "waiver", "pay"]);
  assert.equal(result.kind, "checkout");
  assert.equal(result.bookingId, "bk-9");
  assert.equal(result.expiresAt, "2026-07-19T10:10:00.000Z"); // starts the payment-window countdown
  assert.equal(result.orderId, "order_Example");
});

test("runCheckout returns a confirmed result with expiresAt for wallet-only payments", async () => {
  const result = await runCheckout(
    {
      createHold: async () => ({ bookingId: "bk-10", expiresAt: "2026-07-19T10:10:00.000Z" }),
      acceptWaiver: async () => {},
      initiatePayment: async () => ({ kind: "confirmed" }),
    },
    { selection: {} },
  );
  assert.equal(result.kind, "confirmed");
  assert.equal(result.bookingId, "bk-10");
  assert.equal(result.expiresAt, "2026-07-19T10:10:00.000Z");
});

test("runCheckout stops at a failed hold — waiver and payment are never called", async () => {
  const calls = [];
  await assert.rejects(
    () => runCheckout(
      {
        createHold: async () => ({ bookingId: null }),
        acceptWaiver: async () => { calls.push("waiver"); },
        initiatePayment: async () => { calls.push("pay"); },
      },
      { selection: {} },
    ),
    /Could not restore the booking hold/,
  );
  assert.deepEqual(calls, []);
});

test("getCheckoutBreakdown with no wallet leaves the full total payable via UPI", () => {
  const b = getCheckoutBreakdown({ subtotal: 500, discountAmount: 0, taxAmount: 0, totalAmount: 500 }, 0);
  assert.equal(b.walletApplied, 0);
  assert.equal(b.amountPayable, 500);
  assert.equal(b.hasAdjustments, false);
  assert.equal(b.isWalletOnly, false);
});

test("getCheckoutBreakdown applies a partial wallet credit against the total (UPI + wallet)", () => {
  const b = getCheckoutBreakdown({ subtotal: 500, discountAmount: 50, taxAmount: 0, totalAmount: 450 }, 200);
  assert.equal(b.discountAmount, 50);
  assert.equal(b.walletApplied, 200);
  assert.equal(b.amountPayable, 250);
  assert.equal(b.hasAdjustments, true);
  assert.equal(b.isWalletOnly, false);
});

test("getCheckoutBreakdown caps wallet at the order total and reports wallet-only (no UPI due)", () => {
  const b = getCheckoutBreakdown({ subtotal: 300, totalAmount: 300 }, 1000);
  assert.equal(b.walletApplied, 300);   // capped at total, never credits the surplus
  assert.equal(b.amountPayable, 0);
  assert.equal(b.isWalletOnly, true);
});

test("summarizeCourtSlots derives the session window, duration, and summed price", () => {
  const s = summarizeCourtSlots([
    { startTime: "09:00", endTime: "10:00", price: 250 },
    { startTime: "10:00", endTime: "11:00", price: "250" }, // string price coerced
  ]);
  assert.equal(s.startTime, "09:00");
  assert.equal(s.endTime, "11:00");
  assert.equal(s.slotCount, 2);
  assert.equal(s.durationMins, 120);
  assert.equal(s.courtTotal, 500);
});

test("summarizeCourtSlots is safe for an empty selection", () => {
  const s = summarizeCourtSlots([]);
  assert.equal(s.slotCount, 0);
  assert.equal(s.durationMins, 0);
  assert.equal(s.courtTotal, 0);
  assert.equal(s.startTime, undefined);
});

test("slot duration uses actual intervals and rejects incompatible checkout grids", () => {
  const slot = (startTime, endTime, price = 250) => ({ startTime, endTime, price });
  const cases = [["09:30", 30], ["10:00", 60], ["10:30", 90], ["11:00", 120]];
  for (const [end, duration] of cases) assert.equal(summarizeCourtSlots([slot("09:00", end)]).durationMins, duration);
  const adjacent = [slot("09:00", "09:30"), slot("09:30", "10:00", 300)];
  const mixed = [slot("09:00", "09:30"), slot("09:30", "10:30")];
  const gap = [slot("09:00", "09:30"), slot("10:00", "11:00")];
  assert.equal(summarizeCourtSlots(adjacent).durationMins, 60);
  assert.equal(summarizeCourtSlots(adjacent).courtTotal, 550);
  assert.equal(summarizeCourtSlots(mixed).durationMins, 90);
  assert.equal(summarizeCourtSlots(gap).durationMins, 90);
  const select = (...lists) => buildBookingSelectionPayload({ venueId: "v1", selectedDate: "2026-12-21", selectedCourtsData: lists.map((slots, i) => ({ courtId: `c${i}`, slots })) });
  assert.equal(select(adjacent, adjacent).ok, true);
  assert.equal(select(adjacent, [slot("09:00", "10:00")]).ok, false);
  assert.equal(select(mixed).ok, false);
  assert.equal(select(gap).ok, false);
  assert.equal(select([slot("09:00", "09:00")]).ok, false);
  assert.equal(select([slot("09:00", "09:30"), slot("09:00", "09:30")]).ok, false);
});

test("price units group by court identity and preserve zero amounts", () => {
  const breakdown = { subtotal: 100, coupon_discount: 0, tax: 0, total: 100,
    units: [{ court_id: "c1", court_name: "Court", slot_start_time: "09:00", slot_end_time: "10:00", unit_price: 0 }, { court_id: "c2", court_name: "Court", slot_start_time: "09:00", slot_end_time: "10:00", unit_price: 100 }] };
  assert.deepEqual(normalizePricePreviewResponse({ price_breakdown: breakdown }).breakdown.map(({ amount }) => amount), [0, 100]);
  assert.throws(() => normalizePricePreviewResponse({ price_breakdown: { ...breakdown, units: [{ court_name: "Court", unit_price: 0 }] } }), /Invalid price unit/);
});

/* ── Multi-court selection model (02-BUSINESS-LOGIC §5.1) ─────────────── */

const slot = (startTime, endTime, status = "available") => ({ startTime, endTime, status, price: 500 });

const twoCourtAvailability = () => ([
  {
    courtId: "c1",
    courtName: "Court 1",
    slots: [slot("09:00", "10:00"), slot("10:00", "11:00"), slot("11:00", "12:00"), slot("12:00", "13:00")],
  },
  {
    courtId: "c2",
    courtName: "Court 2",
    slots: [slot("09:00", "10:00", "booked"), slot("10:00", "11:00"), slot("11:00", "12:00"), slot("12:00", "13:00", "pending")],
  },
]);

test("getSharedAvailableSlotTimes intersects availability across all courts", () => {
  const shared = getSharedAvailableSlotTimes(twoCourtAvailability(), ["c1", "c2"]);
  // 09:00 booked on c2, 12:00 pending on c2 → only 10:00 and 11:00 are shared.
  assert.deepEqual([...shared].sort(), ["10:00", "11:00"]);
});

test("getSharedAvailableSlotTimes is empty for fewer than two courts", () => {
  assert.equal(getSharedAvailableSlotTimes(twoCourtAvailability(), ["c1"]).size, 0);
  assert.equal(getSharedAvailableSlotTimes([], []).size, 0);
});

test("reduceSlotClick starts a selection on the first available click", () => {
  const { selections, notice } = reduceSlotClick({
    selections: new Map(),
    availabilityData: twoCourtAvailability(),
    courtId: "c1",
    slot: slot("10:00", "11:00"),
  });
  assert.equal(notice, null);
  assert.deepEqual(selections.get("c1"), { startTime: "10:00", endTime: "11:00" });
});

test("reduceSlotClick ignores unavailable slots without touching state", () => {
  const prev = new Map([["c1", { startTime: "10:00", endTime: "11:00" }]]);
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c2",
    slot: slot("09:00", "10:00", "booked"),
  });
  assert.equal(selections, prev); // same reference — no re-render cascade
  assert.equal(notice, null);
});

test("reduceSlotClick extends the shared range on all selected courts (mirroring)", () => {
  const prev = new Map([
    ["c1", { startTime: "10:00", endTime: "11:00" }],
    ["c2", { startTime: "10:00", endTime: "11:00" }],
  ]);
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c1",
    slot: slot("11:00", "12:00"),
  });
  assert.equal(notice, null);
  assert.deepEqual(selections.get("c1"), { startTime: "10:00", endTime: "12:00" });
  assert.deepEqual(selections.get("c2"), { startTime: "10:00", endTime: "12:00" });
});

test("reduceSlotClick refuses an extension when another selected court is not free (no asymmetry)", () => {
  const prev = new Map([
    ["c1", { startTime: "10:00", endTime: "12:00" }],
    ["c2", { startTime: "10:00", endTime: "12:00" }],
  ]);
  // 12:00 is pending on Court 2 → extending to 12:00–13:00 must be refused.
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c1",
    slot: slot("12:00", "13:00"),
  });
  assert.equal(selections, prev);
  assert.equal(notice.courtId, "c1");
  assert.match(notice.message, /Court 2 isn't free for 10:00 AM–1:00 PM/);
});

test("reduceSlotClick joins an unselected court by mirroring the shared range", () => {
  const prev = new Map([["c1", { startTime: "10:00", endTime: "12:00" }]]);
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c2",
    slot: slot("11:00", "12:00"),
  });
  assert.equal(notice, null);
  // Court 2 mirrors the FULL shared range, not just the clicked slot.
  assert.deepEqual(selections.get("c2"), { startTime: "10:00", endTime: "12:00" });
  assert.deepEqual(selections.get("c1"), { startTime: "10:00", endTime: "12:00" });
});

test("reduceSlotClick refuses joining a court that is not free for the whole shared range", () => {
  const prev = new Map([["c1", { startTime: "09:00", endTime: "11:00" }]]);
  // Court 2's 09:00 slot is booked → it cannot join the 09:00–11:00 session.
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c2",
    slot: slot("10:00", "11:00"),
  });
  assert.equal(selections, prev);
  assert.match(notice.message, /isn't free for the full 9:00 AM–11:00 AM range/);
});

test("reduceSlotClick refuses an out-of-range click on an unselected court with guidance", () => {
  const prev = new Map([["c1", { startTime: "10:00", endTime: "11:00" }]]);
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c2",
    slot: slot("12:00", "13:00"),
  });
  assert.equal(selections, prev);
  assert.match(notice.message, /All courts share the same time range \(10:00 AM–11:00 AM\)/);
});

test("reduceSlotClick removes a court on an in-range click, clearing fully at the last court", () => {
  const both = new Map([
    ["c1", { startTime: "10:00", endTime: "11:00" }],
    ["c2", { startTime: "10:00", endTime: "11:00" }],
  ]);
  const afterFirst = reduceSlotClick({
    selections: both,
    availabilityData: twoCourtAvailability(),
    courtId: "c2",
    slot: slot("10:00", "11:00"),
  });
  assert.equal(afterFirst.selections.has("c2"), false);
  assert.deepEqual(afterFirst.selections.get("c1"), { startTime: "10:00", endTime: "11:00" });

  const afterSecond = reduceSlotClick({
    selections: afterFirst.selections,
    availabilityData: twoCourtAvailability(),
    courtId: "c1",
    slot: slot("10:00", "11:00"),
  });
  assert.equal(afterSecond.selections.size, 0);
});

test("reduceSlotClick jump-fills to a distant slot, selecting the intermediates automatically", () => {
  const prev = new Map([["c1", { startTime: "09:00", endTime: "10:00" }]]);
  // 09:00 selected, tap 12:00 → 09:00 through 13:00 with 10:00/11:00 auto-filled.
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c1",
    slot: slot("12:00", "13:00"),
  });
  assert.equal(notice, null);
  assert.deepEqual(selections.get("c1"), { startTime: "09:00", endTime: "13:00" });
});

test("reduceSlotClick jump-fills backwards from the range start", () => {
  const prev = new Map([["c1", { startTime: "12:00", endTime: "13:00" }]]);
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: twoCourtAvailability(),
    courtId: "c1",
    slot: slot("09:00", "10:00"),
  });
  assert.equal(notice, null);
  assert.deepEqual(selections.get("c1"), { startTime: "09:00", endTime: "13:00" });
});

test("reduceSlotClick refuses a jump-fill that would span an unavailable slot (no gaps)", () => {
  const availabilityData = [
    {
      courtId: "c1",
      courtName: "Court 1",
      slots: [
        slot("09:00", "10:00"),
        slot("10:00", "11:00", "booked"), // hole in the middle
        slot("11:00", "12:00"),
      ],
    },
  ];
  const prev = new Map([["c1", { startTime: "09:00", endTime: "10:00" }]]);
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData,
    courtId: "c1",
    slot: slot("11:00", "12:00"),
  });
  assert.equal(selections, prev);
  assert.match(notice.message, /includes slots that aren't free on this court/);
});

test("reduceSlotClick caps a session at 12 slots with a clear notice", () => {
  const hour = (h) => `${String(h).padStart(2, "0")}:00`;
  const longDay = [{
    courtId: "c1",
    courtName: "Court 1",
    slots: Array.from({ length: 14 }, (_, i) => slot(hour(7 + i), hour(8 + i))),
  }];
  const prev = new Map([["c1", { startTime: "07:00", endTime: "08:00" }]]);
  // 07:00 → tap 19:00 would make 13 slots — one over the backend's cap of 12.
  const { selections, notice } = reduceSlotClick({
    selections: prev,
    availabilityData: longDay,
    courtId: "c1",
    slot: slot("19:00", "20:00"),
  });
  assert.equal(selections, prev);
  assert.match(notice.message, /up to 12 consecutive slots/);

  // Exactly 12 slots (07:00 → tap 18:00) is allowed.
  const ok = reduceSlotClick({
    selections: prev,
    availabilityData: longDay,
    courtId: "c1",
    slot: slot("18:00", "19:00"),
  });
  assert.equal(ok.notice, null);
  assert.deepEqual(ok.selections.get("c1"), { startTime: "07:00", endTime: "19:00" });
});

test("reduceSlotClick caps a session at 8 courts with a clear notice", () => {
  const nineCourts = Array.from({ length: 9 }, (_, i) => ({
    courtId: `c${i + 1}`,
    courtName: `Court ${i + 1}`,
    slots: [slot("09:00", "10:00")],
  }));
  const eightSelected = new Map(
    nineCourts.slice(0, 8).map((c) => [c.courtId, { startTime: "09:00", endTime: "10:00" }]),
  );
  const { selections, notice } = reduceSlotClick({
    selections: eightSelected,
    availabilityData: nineCourts,
    courtId: "c9",
    slot: slot("09:00", "10:00"),
  });
  assert.equal(selections, eightSelected);
  assert.match(notice.message, /up to 8 courts/);
});

test("reducer-produced selections always satisfy the checkout symmetry validation", () => {
  // Walk a full interaction and assert buildBookingSelectionPayload never fails
  // on symmetry — the reducer makes asymmetric states unrepresentable.
  const availabilityData = twoCourtAvailability();
  let selections = new Map();
  const clicks = [
    ["c1", slot("10:00", "11:00")],
    ["c2", slot("10:00", "11:00")],
    ["c1", slot("11:00", "12:00")],
    ["c2", slot("12:00", "13:00", "pending")], // ignored (unavailable)
  ];
  for (const [courtId, s] of clicks) {
    selections = reduceSlotClick({ selections, availabilityData, courtId, slot: s }).selections;
    const selectedCourtsData = [...selections.entries()].map(([id, range]) => {
      const courtSlots = availabilityData.find((c) => c.courtId === id).slots;
      const startIdx = courtSlots.findIndex((sl) => sl.startTime === range.startTime);
      const endIdx = courtSlots.findIndex((sl) => sl.endTime === range.endTime);
      return { courtId: id, courtName: id, slots: courtSlots.slice(startIdx, endIdx + 1) };
    });
    if (selectedCourtsData.length > 0) {
      const payload = buildBookingSelectionPayload({
        venueId: "v1",
        selectedDate: "2026-07-20",
        selectedCourtsData,
      });
      assert.equal(payload.ok, true, `asymmetric state after clicking ${JSON.stringify(s)}`);
    }
  }
});

test("buildBookingSelectionPayload refuses over-limit sessions with actionable messages", () => {
  const hour = (h) => `${String(h).padStart(2, "0")}:00`;
  const thirteenSlots = Array.from({ length: 13 }, (_, i) => ({
    startTime: hour(7 + i),
    endTime: hour(8 + i),
    price: 500,
  }));
  const overSlots = buildBookingSelectionPayload({
    venueId: "v1",
    selectedDate: "2026-07-20",
    selectedCourtsData: [{ courtId: "c1", courtName: "Court 1", slots: thirteenSlots }],
  });
  assert.equal(overSlots.ok, false);
  assert.match(overSlots.message, /up to 12 consecutive slots/);

  const nineCourts = Array.from({ length: 9 }, (_, i) => ({
    courtId: `c${i + 1}`,
    courtName: `Court ${i + 1}`,
    slots: [{ startTime: "09:00", endTime: "10:00", price: 500 }],
  }));
  const overCourts = buildBookingSelectionPayload({
    venueId: "v1",
    selectedDate: "2026-07-20",
    selectedCourtsData: nineCourts,
  });
  assert.equal(overCourts.ok, false);
  assert.match(overCourts.message, /up to 8 courts/);
});

/* ── Hold countdown helpers (03-UI-UX-SPECIFICATION §2.4) ─────────────── */

test("getRemainingSeconds counts down from expiresAt and floors at zero", () => {
  const now = new Date("2026-07-19T10:00:00.000Z").getTime();
  assert.equal(getRemainingSeconds("2026-07-19T10:10:00.000Z", now), 600);
  assert.equal(getRemainingSeconds("2026-07-19T10:00:30.500Z", now), 31); // ceils partial seconds
  assert.equal(getRemainingSeconds("2026-07-19T09:59:59.000Z", now), 0);  // past → 0, never negative
  assert.equal(getRemainingSeconds("garbage", now), 0);                    // invalid → 0 (treated expired)
});

test("formatCountdown renders m:ss with zero-padded seconds", () => {
  assert.equal(formatCountdown(600), "10:00");
  assert.equal(formatCountdown(599), "9:59");
  assert.equal(formatCountdown(61), "1:01");
  assert.equal(formatCountdown(9), "0:09");
  assert.equal(formatCountdown(0), "0:00");
  assert.equal(formatCountdown(-5), "0:00");
  assert.equal(formatCountdown(NaN), "0:00");
});

test("an unresolved order stops checking after 20 seconds and ignores a late response", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const pending = { kind: "order_pending", bookingId: "b", paymentId: "p", expiresAt: new Date(601000).toISOString() };
  let release;
  const status = new Promise(resolve => { release = resolve; });
  let resumed = false;
  const waiting = waitForPaymentOrder(pending, {
    signal: new AbortController().signal,
    getStatus: () => status,
    resumePayment: async () => { resumed = true; },
  });
  t.mock.timers.tick(2000);
  t.mock.timers.tick(18000);
  assert.equal(await waiting, pending);
  release({ ok: true, data: { status: "pending_payment", payments: [{ id: "p", status: "initiated" }] } });
  await status;
  assert.equal(resumed, false);
});

test("order recovery only opens checkout for the original payment", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const pending = { kind: "order_pending", bookingId: "b", paymentId: "p", expiresAt: new Date(601000).toISOString() };
  const waiting = waitForPaymentOrder(pending, {
    signal: new AbortController().signal,
    getStatus: async () => ({ ok: true, data: { status: "pending_payment", payments: [{ id: "p", status: "initiated" }] } }),
    resumePayment: async () => ({ kind: "checkout", bookingId: "b", paymentId: "different" }),
  });
  t.mock.timers.tick(2000);
  assert.equal((await waiting).kind, "error");
});

test("reports the server's expired hold before the browser countdown reaches zero", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const pending = { kind: "order_pending", bookingId: "b", paymentId: "p", expiresAt: new Date(601000).toISOString() };
  const waiting = waitForPaymentOrder(pending, {
    signal: new AbortController().signal,
    getStatus: async () => ({ ok: true, data: { status: "pending_payment", expiresAt: new Date(2000).toISOString() } }),
    resumePayment: async () => assert.fail("An expired hold cannot be resumed"),
  });
  t.mock.timers.tick(2000);
  assert.deepEqual(await waiting, { kind: "error", bookingId: "b", code: "hold_expired" });
});

test("normalizes a hold that expires while checkout is committing", async () => {
  const expiresAt = "2026-07-19T10:10:00.000Z";
  const result = await runCheckout({
    createHold: async () => ({ bookingId: "b", expiresAt }),
    acceptWaiver: async () => { throw Object.assign(new Error("Booking hold has expired"), { status: 410, code: "BOOKING_EXPIRED" }); },
    initiatePayment: async () => assert.fail("An expired hold cannot be paid"),
  }, { selection: {} });
  assert.equal(result.code, "hold_expired");
  assert.equal(result.bookingId, "b");
});

test("keeps the committed hold when initiating Razorpay checkout times out", async () => {
  const expiresAt = "2026-07-19T10:10:00.000Z";
  const result = await runCheckout({
    createHold: async () => ({ bookingId: "bk-1", expiresAt }),
    acceptWaiver: async () => {},
    initiatePayment: async () => { throw Error("temporarily unreachable"); },
  }, { selection: {} });
  assert.equal(result.kind, "error");
  assert.equal(result.bookingId, "bk-1");
  assert.equal(result.expiresAt, expiresAt);
});

test("leaves the Razorpay minimum payable when only part of a booking can use credits", () => {
  const split = getCheckoutBreakdown({totalAmount: 500}, 499.75);
  assert.equal(split.walletApplied, 499);
  assert.equal(split.amountPayable, 1);
});
