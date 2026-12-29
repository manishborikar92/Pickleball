import { expect, test } from "@playwright/test";
import { expectConfirmation } from "./confirmation.js";
import { capture } from "./guide-capture.js";

const fixtureApi = "http://127.0.0.1:5501/api/v1/__test";
const initialPassword = "Browser-Initial-Test-Password!";
const resetPassword = "Browser-Reset-Test-Password!";
const changedPassword = "Browser-Changed-Test-Password!";
test.describe.configure({ mode: "serial" });

async function signIn(page, email, password) {
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole("button", { name: "Sign In as Admin" }).click();
}

async function fillNewPassword(page, password) {
  await page.getByLabel(/^New password/).fill(password);
  await page.getByLabel(/^Confirm new password/).fill(password);
}

async function getLink(request, role, purpose) {
  const response = await request.get(`${fixtureApi}/link/${purpose}?role=${role}`);
  expect(response.ok()).toBeTruthy();
  const { link } = await response.json();
  return link;
}

test("manage locked accounts and customer credits and verify a replacement phone", async ({ page, request }) => {
  test.setTimeout(120000);
  expect((await request.post(`${fixtureApi}/reset-login-limit`)).ok()).toBeTruthy();
  const { root, lockedEmail, phone, newPhone } = await (await request.get(`${fixtureApi}/management`)).json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/login?next=/admin/users");
  await capture(page, "sign-in");
  await page.getByLabel(/^Email/).fill(lockedEmail);
  const password = page.locator('input[name="password"]');
  await password.fill(root.password);
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue(root.password);
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Sign In as Admin" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Account locked due to too many failed attempts" })).toContainText(/Account locked due to too many failed attempts\. Try again at .*IST/);
  await capture(page, "lockout", page.getByRole("alert").filter({ hasText: "Account locked" }));
  await signIn(page, root.email, root.password);
  await expect(page).toHaveURL(/\/admin\/users$/);
  await page.getByRole("tab", { name: "Administrator accounts" }).click();
  const account = page.locator('article').filter({ hasText: lockedEmail });
  await expect(account).toContainText("locked");
  await capture(page, "accounts", account, [account.getByText(lockedEmail)]);
  await account.getByRole("button", { name: "Unlock", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(account).toContainText("active");
  await expectConfirmation(page, "Account unlocked.");
  await page.getByRole("tab", { name: "Customers", exact: true }).click();
  await page.getByLabel("Customer phone").fill(phone);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Browser Customer" })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await capture(page, "customers", page.locator("#workspace"), [page.getByLabel("Customer phone"), page.getByText(phone, { exact: false })]);
  await page.getByRole("tab", { name: /^wallet$/i }).click({ timeout: 10000 });
  await page.getByText("Issue manual credit", { exact: true }).click();
  await page.getByLabel("Credit amount (INR)").fill("250.25");
  await page.getByLabel("Reason (visible to customer)").fill("Browser service credit");
  await capture(page, "credits", page.locator("details").filter({ hasText: "Issue manual credit" }));
  await page.getByRole("button", { name: "Issue credit", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("Browser service credit", { exact: true })).toBeVisible();
  await expectConfirmation(page, "Wallet credit issued.");
  await page.getByRole("button", { name: "Dismiss confirmation" }).click();
  await capture(page, "credit-posted", page.getByRole("tabpanel", { name: "Wallet" }));
  await page.getByText("Change customer phone", { exact: true }).click();
  await page.getByLabel("New phone number").fill(newPhone);
  await page.getByRole("button", { name: "Send verification code" }).click();
  await expect(page.getByLabel("Code sent to the new number")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Verification code sent to the new phone." })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Dismiss confirmation" })).toHaveCount(0);
  await capture(page, "phone", page.locator("details").filter({ hasText: "Change customer phone" }), [page.getByLabel("New phone number")]);
  await page.getByLabel("Code sent to the new number").fill("123456");
  await page.getByRole("button", { name: "Verify and update phone" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText(`${newPhone} · Verified`)).toBeVisible();
  const updated = await expectConfirmation(page, "Customer phone updated.");
  await capture(page, "phone-updated", updated.locator(".."));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("tab", { name: /^bookings$/i }).click({ timeout: 10000 });
  await expect(page.getByRole("table")).toBeVisible();
});

test("invite, activate, recover account and clear a forced password change", async ({ page, browser, request }) => {
  test.setTimeout(120000);
  expect((await request.post(`${fixtureApi}/reset-login-limit`)).ok()).toBeTruthy();
  const { root, browserEmails } = await (await request.get(`${fixtureApi}/fixture`)).json();
  await page.goto("/admin/login?next=/admin/users");
  await signIn(page, root.email, root.password);
  await expect(page).toHaveURL(/\/admin\/users$/);
  await page.getByRole("tab", { name: "Administrator accounts" }).click();
  await expect(page.getByText("Invite an administrator", { exact: true })).toBeVisible();
  const roles = process.env.ADMIN_DESKTOP_AUDIT === "1" ? Object.keys(browserEmails) : ["staff"];
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") {
    await page.goto("/admin/notifications");
    await expect(page.getByText("You cannot view notifications at this venue.", { exact: true })).toBeVisible();
    await expect(page.getByRole("switch")).toHaveCount(0);
    await page.goto("/admin/users?tab=accounts");
  }
  for (const role of roles) {
    await test.step(`Verify ${role} account lifecycle`, async () => {
      await exerciseLifecycle(page, browser, request, role, browserEmails[role]);
    });
  }
});

async function exerciseLifecycle(page, browser, request, role, browserEmail) {
  await page.reload();
  const invitation = page.locator("details").filter({ hasText: "Invite an administrator" });
  await invitation.getByText("Invite an administrator", { exact: true }).click();
  if (role === "staff") await capture(page, "invitations", invitation);
  await invitation.getByLabel(/^Full name/).fill("Browser Test Admin");
  await invitation.getByLabel(/^Admin email/).fill(browserEmail);
  await invitation.getByRole("combobox", { name: "Role" }).selectOption(role);
  await invitation.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(invitation.getByRole("status")).toContainText("Invitation email is queued");
  const firstActivation = await getLink(request, role, "activate");
  await expect(invitation.getByLabel(/^Full name/)).toHaveValue("Browser Test Admin");
  await expect(invitation.getByLabel(/^Admin email/)).toHaveValue(browserEmail);
  await expect(invitation.getByRole("combobox", { name: "Role" })).toHaveValue(role);
  const resend = page.getByRole("article").filter({ hasText: browserEmail }).getByRole("button", { name: "Resend link" });
  await resend.click();
  const delivery = page.getByRole("status").filter({ hasText: /existing invitation/i });
  await expect(delivery).toHaveCount(1);
  await expect(delivery).toBeVisible();
  expect((await getLink(request, role, "activate")) === firstActivation).toBe(true);
  expect((await request.post(fixtureApi + "/invitation-cooldown")).ok()).toBe(true);
  await resend.click();
  await expect.poll(() => getLink(request, role, "activate")).not.toBe(firstActivation);
  const activation = await getLink(request, role, "activate");
  expect(activation !== firstActivation).toBe(true);

  const context = await browser.newContext({
    viewport: process.env.ADMIN_DESKTOP_AUDIT === "1" ? { width: 1440, height: 900 } : { width: 390, height: 844 },
  });
  const admin = await context.newPage();
  await admin.goto(firstActivation);
  await fillNewPassword(admin, initialPassword);
  await admin.getByRole("button", { name: "Activate account" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: /invalid or expired/i })).toBeVisible();
  const response = await admin.goto(activation);
  expect(response.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response.headers()["cache-control"]).toContain("no-store");
  await expect(admin).toHaveURL(/\/admin\/activate$/);
  if (role === "staff") await capture(admin, "activation", admin.getByRole("heading", { name: "Set your admin password" }).locator(".."));
  await fillNewPassword(admin, initialPassword);
  await admin.getByRole("button", { name: "Activate account" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Your account is active" })).toBeVisible();
  if (process.env.ADMIN_DESKTOP_AUDIT !== "1") {
    await admin.getByRole("link", { name: "Back to admin sign-in" }).click();
    await signIn(admin, browserEmail, initialPassword);
    await expect(admin).toHaveURL(/\/admin\/overview$/);
    await expect(admin.getByRole("heading", { name: "Admin Command Center" })).toBeVisible();
  }

  await admin.goto("/admin/forgot-password");
  if (role === "staff") await capture(admin, "recovery", admin.getByRole("heading", { name: "Recover your admin account" }).locator(".."));
  await admin.getByLabel(/^Admin email/).fill(browserEmail);
  await admin.getByRole("button", { name: "Send reset link" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "If that email belongs" })).toBeVisible();
  const reset = await getLink(request, role, "reset-password");
  await admin.goto(reset);
  if (role === "staff") await capture(admin, "reset", admin.getByRole("heading", { name: "Reset your admin password" }).locator(".."));
  await fillNewPassword(admin, resetPassword);
  await admin.getByRole("button", { name: "Reset password" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Your password was reset" })).toBeVisible();
  await admin.goto(reset);
  await fillNewPassword(admin, changedPassword);
  await admin.getByRole("button", { name: "Reset password" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "This reset link" })).toContainText("invalid or expired");
  await expect(admin.getByRole("link", { name: "Request a new reset link" })).toBeVisible();

  expect((await request.post(`${fixtureApi}/force?role=${role}`)).ok()).toBeTruthy();
  await admin.goto("/admin/login?next=/admin/users");
  await signIn(admin, browserEmail, resetPassword);
  await expect(admin).toHaveURL(/\/admin\/change-password$/);
  await admin.goto("/admin/users");
  await expect(admin).toHaveURL(/\/admin\/change-password$/);
  await admin.goto("/admin/documentation");
  await expect(admin).toHaveURL(/\/admin\/change-password$/);
  expect((await admin.request.get("/admin/documentation/images/sign-in")).status()).toBe(403);
  if (role === "staff") await capture(admin, "password-change", admin.getByRole("heading", { name: "Change your password to continue" }).locator(".."));
  await admin.getByLabel(/^Current password/).fill(resetPassword);
  await fillNewPassword(admin, changedPassword);
  await admin.getByRole("button", { name: "Change password" }).click();
  await expect(admin).toHaveURL(/\/admin\/overview$/);
  await expect(admin.getByRole("heading", { name: "Admin Command Center" })).toBeVisible();
  await expect(admin.getByText("Active Courts", { exact: true }).locator("..")).toContainText("0");
  await admin.goto("/admin/users?tab=accounts");
  await expect(admin.getByText("Invite an administrator", { exact: true })).toHaveCount(role === "super_admin" ? 1 : 0);
  await context.close();
}
