import { expect, test } from "@playwright/test";

const fixtureApi = "http://127.0.0.1:5501/api/v1/__test";
const initialPassword = "Browser-Initial-Test-Password!";
const resetPassword = "Browser-Reset-Test-Password!";
const changedPassword = "Browser-Changed-Test-Password!";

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

test.afterAll(async ({ request }) => {
  await request.post(`${fixtureApi}/cleanup`);
});

test("invite, activate, recover account and clear a forced password change", async ({ page, browser, request }) => {
  test.setTimeout(120000);
  const { root, browserEmails } = await (await request.get(`${fixtureApi}/fixture`)).json();
  await page.goto("/admin/login?next=/admin/users");
  await signIn(page, root.email, root.password);
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByText("Invite an administrator", { exact: true })).toBeVisible();
  const roles = process.env.ADMIN_DESKTOP_AUDIT === "1" ? Object.keys(browserEmails) : ["staff"];
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") {
    await page.goto("/admin/settings");
    await expect(page.getByText("You cannot manage settings at this venue.", { exact: true })).toBeVisible();
    await expect(page.getByRole("switch")).toHaveCount(0);
    await page.goto("/admin/users");
  }
  for (const role of roles) {
    await test.step(`Verify ${role} account lifecycle`, async () => {
      await exerciseLifecycle(page, browser, request, role, browserEmails[role]);
    });
  }
});

async function exerciseLifecycle(page, browser, request, role, browserEmail) {
  await page.reload();
  await page.getByText("Invite an administrator", { exact: true }).click();
  await page.getByLabel(/^Full name/).fill("Browser Test Admin");
  await page.getByLabel(/^Admin email/).fill(browserEmail);
  await page.getByRole("combobox", { name: "Role" }).selectOption(role);
  await page.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Invitation email is queued");
  const firstActivation = await getLink(request, role, "activate");
  await expect(page.getByLabel(/^Full name/)).toHaveValue("Browser Test Admin");
  await expect(page.getByLabel(/^Admin email/)).toHaveValue(browserEmail);
  await expect(page.getByRole("combobox", { name: "Role" })).toHaveValue(role);
  await page.getByRole("button", { name: "Resend invitation", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(/existing invitation/i);
  expect((await getLink(request, role, "activate")) === firstActivation).toBe(true);
  expect((await request.post(`${fixtureApi}/invitation-cooldown`)).ok()).toBe(true);
  await Promise.all([
    page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/admin/users")),
    page.getByRole("button", { name: "Resend invitation", exact: true }).click(),
  ]);
  await expect(page.getByRole("status")).toContainText("Invitation email is queued");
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
  await fillNewPassword(admin, initialPassword);
  await admin.getByRole("button", { name: "Activate account" }).click();
  await expect(admin.getByRole("status")).toContainText("Your account is active");
  if (process.env.ADMIN_DESKTOP_AUDIT !== "1") {
    await admin.getByRole("link", { name: "Back to admin sign-in" }).click();
    await signIn(admin, browserEmail, initialPassword);
    await expect(admin).toHaveURL(/\/admin\/overview$/);
  }

  await admin.goto("/admin/forgot-password");
  await admin.getByLabel(/^Admin email/).fill(browserEmail);
  await admin.getByRole("button", { name: "Send reset link" }).click();
  await expect(admin.getByRole("status")).toContainText("If that email belongs");
  const reset = await getLink(request, role, "reset-password");
  await admin.goto(reset);
  await fillNewPassword(admin, resetPassword);
  await admin.getByRole("button", { name: "Reset password" }).click();
  await expect(admin.getByRole("status")).toContainText("Your password was reset");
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
  await admin.getByLabel(/^Current password/).fill(resetPassword);
  await fillNewPassword(admin, changedPassword);
  await admin.getByRole("button", { name: "Change password" }).click();
  await expect(admin).toHaveURL(/\/admin\/overview$/);
  await admin.goto("/admin/users");
  await expect(admin.getByText("Invite an administrator", { exact: true })).toHaveCount(role === "super_admin" ? 1 : 0);
  await context.close();
}
