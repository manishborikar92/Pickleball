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

async function getLink(request, purpose) {
  const response = await request.get(`${fixtureApi}/link/${purpose}`);
  expect(response.ok()).toBeTruthy();
  const { link } = await response.json();
  return link;
}

test.afterAll(async ({ request }) => {
  await request.post(`${fixtureApi}/cleanup`);
});

test("invite, activate, recover account and clear a forced password change", async ({ page, browser, request }) => {
  const { root, browserEmail } = await (await request.get(`${fixtureApi}/fixture`)).json();
  await page.goto("/admin/login?next=/admin/users");
  await signIn(page, root.email, root.password);
  await expect(page).toHaveURL(/\/admin\/users$/);
  await page.getByText("Invite an administrator", { exact: true }).click();
  await page.getByLabel(/^Full name/).fill("Browser Test Admin");
  await page.getByLabel(/^Admin email/).fill(browserEmail);
  await page.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Invitation email is queued");
  const activation = await getLink(request, "activate");

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const admin = await context.newPage();
  const response = await admin.goto(activation);
  expect(response.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response.headers()["cache-control"]).toContain("no-store");
  await expect(admin).toHaveURL(/\/admin\/activate$/);
  await fillNewPassword(admin, initialPassword);
  await admin.getByRole("button", { name: "Activate account" }).click();
  await expect(admin.getByRole("status")).toContainText("Your account is active");
  await admin.getByRole("link", { name: "Back to admin sign-in" }).click();
  await signIn(admin, browserEmail, initialPassword);
  await expect(admin).toHaveURL(/\/admin\/overview$/);

  await admin.goto("/admin/forgot-password");
  await admin.getByLabel(/^Admin email/).fill(browserEmail);
  await admin.getByRole("button", { name: "Send reset link" }).click();
  await expect(admin.getByRole("status")).toContainText("If that email belongs");
  const reset = await getLink(request, "reset-password");
  await admin.goto(reset);
  await fillNewPassword(admin, resetPassword);
  await admin.getByRole("button", { name: "Reset password" }).click();
  await expect(admin.getByRole("status")).toContainText("Your password was reset");
  await admin.goto(reset);
  await fillNewPassword(admin, changedPassword);
  await admin.getByRole("button", { name: "Reset password" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "This reset link" })).toContainText("invalid or expired");
  await expect(admin.getByRole("link", { name: "Request a new reset link" })).toBeVisible();

  expect((await request.post(`${fixtureApi}/force`)).ok()).toBeTruthy();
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
  await expect(admin.getByText("Invite an administrator", { exact: true })).toHaveCount(0);
  await context.close();
});
