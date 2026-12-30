import assert from "node:assert/strict";
import test from "node:test";
import { adminTabs, adminDestination, PUBLIC_ADMIN_PATHS } from "../src/lib/admin-navigation.js";
import { adminChangePasswordSchema, adminNewPasswordSchema, adminTokenSchema } from "../src/lib/schemas/admin-auth.js";
import { adminLockoutMessage } from "../src/lib/admin-lockout.js";
import { creditSchema, phoneUpdateSchema } from "../src/lib/schemas/admin-users.js";

test("admin redirects accept ordinary admin routes and reject token and auth destinations", () => {
  assert.equal(adminDestination("/admin/users"), "/admin/users");
  assert.equal(adminDestination("/admin/courts?status=active"), "/admin/courts?status=active");
  assert.equal(adminDestination("/admin/courts?status=closed"), "/admin");
  assert.equal(adminDestination("/admin/documentation?topic=walk-in"), "/admin/documentation?topic=walk-in");
  for (const query of ["topic=../users", "topic=walk-in&topic=courts", "q=phone", "topic=123456"]) {
    assert.equal(adminDestination("/admin/documentation?" + query), "/admin");
  }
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

test("admin sign-in preserves supported navigation and rejects sensitive or ambiguous parameters", () => {
  const path = "/admin/bookings?tab=list&group=booked_sessions&from=2027-01-01&page=2";
  assert.equal(adminDestination(path), path);
  for (const query of ["tab=blocks", "tab=list&tab=list", "tab=accounts", "phone=9876543210", "token=bad", "from=2027-02-30", "page=-1"]) {
    assert.equal(adminDestination("/admin/bookings?" + query), "/admin");
  }
  assert.equal(adminTabs("notifications", ["manage_bookings"], "delivery").activeTab, "activity");
  assert.equal(adminTabs("bookings", ["walk_in_entry"], "blocks").activeTab, "walk-in");
  assert.equal(adminTabs("users", ["manage_bookings", "manage_courts"]).activeTab, "customers");
});
