import { expect, test } from "@playwright/test";

const fixtureApi = "http://127.0.0.1:5501/api/v1/__test/booking-history";
const previous = (page) => page.getByRole("button", { name: "Previous Page" });
const next = (page) => page.getByRole("button", { name: "Next Page" });
const status = (page) => page.getByRole("combobox", { name: "Status" });
const rows = (page) => page.getByRole("combobox", { name: "Rows per page" });

async function signIn(page, phone, target = "/dashboard/bookings") {
  await page.goto(target);
  await expect(page).toHaveURL(/\/login\?/);
  expect(new URL(page.url()).searchParams.get("next")).toBe(target);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: /Send OTP/ }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: "Verify OTP" }).click();
  await expect(page).toHaveURL(new URL(target, page.url()).href);
}

async function expectPagination(page, start, end, total, current, pages) {
  await expect(page.getByText(`Showing ${start} to ${end} of ${total} entries`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Page ${current} of ${pages}`, { exact: true })).toBeVisible();
}

async function expectVisibleBooking(page, id, path = "review") {
  const matching = page.locator(`a[href="/${path}/${id}"]:visible`);
  await expect(matching).toHaveCount(1);
  await expect(matching).toBeVisible();
}

test("customer booking history uses API pagination, status filters and recoverable navigation", async ({ page, request, browser }) => {
  test.setTimeout(90000);
  const response = await request.post(fixtureApi);
  expect(response.ok()).toBe(true);
  const fixture = await response.json();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, fixture.phone, "/dashboard/bookings?page=2&status=completed");
    await expectPagination(page, 6, 10, 24, 2, 5);
    await expect(status(page)).toHaveValue("completed");
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expectPagination(page, 1, 5, 29, 1, 6);
    await expect(previous(page)).toBeDisabled();
    await expectVisibleBooking(page, fixture.ids[0]);
    await expect(page.getByRole("button", { name: "Reservation Date" })).toHaveCount(0);
    await rows(page).selectOption("20");
    await expectPagination(page, 1, 20, 29, 1, 2);

    expect((await request.post(`${fixtureApi}/next-read/delay?page=2&limit=20`)).ok()).toBe(true);
    await next(page).click();
    await expect(page.getByRole("status", { name: "Loading results" })).toBeVisible();
    await expect(status(page)).toBeDisabled();
    await expect(next(page)).toBeDisabled();
    await expectPagination(page, 21, 29, 29, 2, 2);
    await expect(next(page)).toBeDisabled();
    await expectVisibleBooking(page, fixture.rewardId);
    await expectVisibleBooking(page, fixture.reviewedId, "booking");
    await expect(page.getByRole("link", { name: /Scratch card waiting/i })).toBeVisible();
    await expect(page.locator(`a[href="/review/${fixture.otherId}"]`)).toHaveCount(0);

    await status(page).selectOption("completed");
    await expectPagination(page, 1, 20, 24, 1, 2);
    await expect(page).toHaveURL(/status=completed/);
    await next(page).click();
    await expectPagination(page, 21, 24, 24, 2, 2);
    await page.reload();
    await expect(status(page)).toHaveValue("completed");
    await expectPagination(page, 21, 24, 24, 2, 2);
    await previous(page).click();
    await expectPagination(page, 1, 20, 24, 1, 2);
    await page.goBack();
    await expectPagination(page, 21, 24, 24, 2, 2);
    await page.goForward();
    await expectPagination(page, 1, 20, 24, 1, 2);
    await next(page).click();
    await expectPagination(page, 21, 24, 24, 2, 2);
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expectPagination(page, 1, 20, 29, 1, 2);
    await expect(status(page)).toHaveValue("");

    await page.goto("/dashboard/bookings?page=90&limit=10&status=completed");
    await expectPagination(page, 21, 24, 24, 3, 3);
    await expect(page).toHaveURL(/page=3&limit=10&status=completed/);
    await rows(page).selectOption("5");
    await expectPagination(page, 1, 5, 24, 1, 5);
    await page.goto("/dashboard/bookings?page=abc&limit=101&status=confirmed");
    await expectPagination(page, 1, 1, 1, 1, 1);
    await expect(page).toHaveURL(/\/dashboard\/bookings\?status=confirmed$/);

    expect((await request.post(`${fixtureApi}/next-read/failure?page=1&limit=5&status=cancelled`)).ok()).toBe(true);
    await status(page).selectOption("cancelled");
    await expect(page.getByRole("alert").filter({ hasText: "Could not load your bookings" })).toBeVisible();
    await expect(page.getByText("No matching bookings")).toHaveCount(0);
    await page.getByRole("button", { name: "Try Again" }).click();
    await expectPagination(page, 1, 3, 3, 1, 1);
    await expect(status(page)).toHaveValue("cancelled");

    expect((await request.post(`${fixtureApi}/next-read/malformed?page=1&limit=5&status=completed`)).ok()).toBe(true);
    await status(page).selectOption("completed");
    await expect(page.getByRole("alert").filter({ hasText: "Could not load your bookings" })).toBeVisible();
    await page.getByRole("button", { name: "Try Again" }).click();
    await expectPagination(page, 1, 5, 24, 1, 5);

    await page.setViewportSize({ width: 390, height: 844 });
    expect((await request.post(`${fixtureApi}/malformed-pending-rewards`)).ok()).toBe(true);
    await page.goto("/dashboard/bookings?page=5&status=completed");
    await expectPagination(page, 21, 24, 24, 5, 5);
    await expectVisibleBooking(page, fixture.rewardId);
    await expect(page.getByRole("link", { name: /Scratch card waiting/i })).toHaveCount(0);
    await page.reload();
    await expectPagination(page, 21, 24, 24, 5, 5);
    await expect(page.getByRole("link", { name: /Scratch card waiting/i })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await status(page).selectOption("");
    await expectPagination(page, 1, 5, 29, 1, 6);

    const emptyContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const emptyPage = await emptyContext.newPage();
      await signIn(emptyPage, fixture.emptyPhone);
      await expect(emptyPage.getByText("No bookings yet")).toBeVisible();
      await expectPagination(emptyPage, 0, 0, 0, 1, 1);
      await status(emptyPage).selectOption("completed");
      await expect(emptyPage.getByText("No matching bookings")).toBeVisible();
      await emptyPage.getByRole("button", { name: "Reset Filters" }).click();
      await expect(emptyPage.getByText("No bookings yet")).toBeVisible();
    } finally {
      await emptyContext.close();
    }
  } finally {
    expect((await request.delete(fixtureApi)).ok()).toBe(true);
  }
});
