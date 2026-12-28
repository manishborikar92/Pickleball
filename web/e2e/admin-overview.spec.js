import { expect, test } from "@playwright/test";

const fixtureUrl = "http://127.0.0.1:5501/api/v1/__test/overview/launch-venue-unavailable";

test("overview uses an active authorized venue when the launch venue is unavailable", async ({ page, request }) => {
  try {
    const setup = await request.post(fixtureUrl);
    expect(setup.ok(), `Overview fixture returned HTTP ${setup.status()}`).toBe(true);
    const { email, password } = await setup.json();
    await page.goto("/admin/login");
    await page.getByLabel(/^Email/).fill(email);
    await page.getByLabel(/^Password/).fill(password);
    await page.getByRole("button", { name: "Sign In as Admin" }).click();
    await expect(page).toHaveURL(/\/admin\/overview$/);
    await expect(page.getByRole("heading", { name: "Admin Command Center" })).toBeVisible();
    const activeCourts = page.getByText("Active Courts", { exact: true }).locator("..");
    await expect(activeCourts.getByText("1", { exact: true })).toBeVisible();
    await expect(page.getByText("Revenue Today", { exact: true }).locator("..")).toContainText("₹0");
    await expect(page.getByText("Pending Holds", { exact: true }).locator("..")).toContainText("0");
    await expect(page.getByText("Utilization", { exact: true }).locator("..")).toContainText("N/A");
    await expect(page.getByText("No operating slots today.")).toBeVisible();
    await expect(page.getByText("No records in Today's Activity")).toBeVisible();
    expect((await request.post("http://127.0.0.1:5501/api/v1/__test/overview/failure")).ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Admin Error" })).toBeVisible();
    await page.getByRole("button", { name: "Try Again" }).click();
    await expect(page.getByRole("heading", { name: "Admin Command Center" })).toBeVisible();
    await page.goto("/admin/documentation?topic=overview");
    await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Documentation topics" }).getByText("Weekly hours")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open panel" })).toHaveAttribute("href", "/admin/overview");
  } finally {
    expect((await request.delete(fixtureUrl)).ok()).toBe(true);
  }
});
