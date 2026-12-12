import assert from "node:assert/strict";
import test from "node:test";
import { adminDestination, PUBLIC_ADMIN_PATHS } from "../src/lib/admin-navigation.js";
import { adminChangePasswordSchema, adminNewPasswordSchema, adminTokenSchema } from "../src/lib/schemas/admin-auth.js";

test("admin redirects accept ordinary admin routes and reject token and auth destinations", () => {
  assert.equal(adminDestination("/admin/users"), "/admin/users");
  for (const path of [...PUBLIC_ADMIN_PATHS, "/admin/change-password", "//outside.example", "/admin/users?token=secret", "/dashboard"]) {
    assert.equal(adminDestination(path), "/admin");
  }
});

test("admin password forms enforce confirmation and bcrypt UTF-8 length limits", () => {
  const maxBytes = "😀".repeat(18);
  assert.ok(adminNewPasswordSchema.safeParse({ password: maxBytes, confirmation: maxBytes }).success);
  assert.equal(adminNewPasswordSchema.safeParse({ password: maxBytes + "a", confirmation: maxBytes + "a" }).success, false);
  assert.equal(adminChangePasswordSchema.safeParse({ currentPassword: "password", password: "new-password", confirmation: "wrong" }).success, false);
  assert.ok(adminTokenSchema.safeParse("a".repeat(43)).success);
  assert.equal(adminTokenSchema.safeParse("a".repeat(42)).success, false);
});
