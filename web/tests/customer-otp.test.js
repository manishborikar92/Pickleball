import assert from "node:assert/strict";
import test from "node:test";
import { isCustomerOtpResponse, maskCustomerPhone, nationalPhone, otpCooldown } from "../src/lib/customerOtp.js";
import { getRemainingSeconds } from "../src/lib/bookingEngine.js";

test("phone prefilling strips the country prefix and OTP display masks all but five national digits", () => {
  for (const phone of ["+919876543210", "9876543210", "98765 43210"]) {
    assert.equal(nationalPhone(phone), "9876543210");
    assert.equal(maskCustomerPhone(phone), "+91 XXXXX 43210");
  }
  assert.equal(maskCustomerPhone("invalid"), "+91 XXXXX XXXXX");
  assert.equal(maskCustomerPhone("+918765412345"), "+91 XXXXX 12345");
});

test("OTP cooldown uses a wall-clock deadline and supports the server's remaining wait", () => {
  const now = Date.parse("2026-12-18T08:00:00.000Z");
  const initial = otpCooldown(30, now);
  assert.equal(getRemainingSeconds(initial.expiresAt, now), 30);
  assert.equal(getRemainingSeconds(initial.expiresAt, now + 29999), 1);
  assert.equal(getRemainingSeconds(initial.expiresAt, now + 30000), 0);
  const retry = otpCooldown(18, now + 45000);
  assert.equal(getRemainingSeconds(retry.expiresAt, now + 45000), 18);
  assert.equal(getRemainingSeconds(retry.expiresAt, now + 63000), 0);
  assert.equal(otpCooldown(undefined, now).duration, 30);
});

test("OTP verification accepts only customer-scoped responses and documented next steps", () => {
  for (const next_step of ["complete_onboarding", "resume_booking"]) {
    assert.equal(isCustomerOtpResponse({ user: { role: "customer" }, next_step }), true);
    assert.equal(isCustomerOtpResponse({ user: { role: "manager" }, next_step }), false);
  }
  assert.equal(isCustomerOtpResponse({ user: { role: "customer" }, next_step: "admin_dashboard" }), false);
  assert.equal(isCustomerOtpResponse(undefined), false);
});
