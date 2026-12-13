import assert from "node:assert/strict";
import test from "node:test";
import { getOperationalRange, getOperationalSlots } from "../src/lib/adminSlotSelection.js";
import { buildDateWindow, getPaymentReceiptDetails } from "../src/lib/bookingEngine.js";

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

test("customer date buttons include the API-provided last bookable date", () => {
  const days = buildDateWindow({ startDate: "2026-12-13", advanceBookingDays: 7, lastBookableDate: "2026-12-20" });
  assert.equal(days.length, 8);
  assert.equal(days.at(-1).iso, "2026-12-20");
});

test("a successful walk-in payment is presented as cash in the customer receipt", () => {
  const receipt = getPaymentReceiptDetails({ total_amount: 500, payments: [{ gateway: "cash", status: "success", amount: 500 }] });
  assert.equal(receipt.paymentModeLabel, "Payment Method: Cash");
  assert.equal(receipt.displayAmount, 500);
  assert.equal(receipt.upiAmount, 0);
});
