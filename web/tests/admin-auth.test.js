import assert from "node:assert/strict";
import test from "node:test";
import { adminDestination, PUBLIC_ADMIN_PATHS } from "../src/lib/admin-navigation.js";
import { adminChangePasswordSchema, adminNewPasswordSchema, adminTokenSchema } from "../src/lib/schemas/admin-auth.js";
import { adminLockoutMessage } from "../src/lib/admin-lockout.js";
import { creditSchema, phoneUpdateSchema } from "../src/lib/schemas/admin-users.js";

test("admin redirects accept ordinary admin routes and reject token and auth destinations", () => {
  assert.equal(adminDestination("/admin/users"), "/admin/users");
  for (const path of [...PUBLIC_ADMIN_PATHS, "/admin/change-password", "//outside.example", "/admin/users?token=secret", "/dashboard"]) {
    assert.equal(adminDestination(path), "/admin");
  }
});

test("lockout expiry comes from the server and includes the next calendar day in IST", () => {
  assert.match(adminLockoutMessage("2026-12-18T20:00:00Z"), /19 Dec.*1:30.*IST/i);
  assert.match(adminLockoutMessage("bad"), /try again later/i);
});

test("admin customer forms validate credit precision and purpose-bound verification", () => {
  assert.equal(creditSchema.safeParse({ amount: "1.001", reason: "Adjustment" }).success, false);
  assert.equal(creditSchema.safeParse({ amount: "250.25", reason: "Adjustment" }).success, true);
  assert.equal(phoneUpdateSchema.safeParse({ phone: "9876543210", otp: "123456" }).success, false);
});

test("admin password forms enforce confirmation and bcrypt UTF-8 length limits", () => {
  const maxBytes = "😀".repeat(18);
  assert.ok(adminNewPasswordSchema.safeParse({ password: maxBytes, confirmation: maxBytes }).success);
  assert.equal(adminNewPasswordSchema.safeParse({ password: maxBytes + "a", confirmation: maxBytes + "a" }).success, false);
  assert.equal(adminChangePasswordSchema.safeParse({ currentPassword: "password", password: "new-password", confirmation: "wrong" }).success, false);
  assert.ok(adminTokenSchema.safeParse("a".repeat(43)).success);
  assert.equal(adminTokenSchema.safeParse("a".repeat(42)).success, false);
});
