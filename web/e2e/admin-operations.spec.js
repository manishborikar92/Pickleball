import { expect, test } from "@playwright/test";

const fixtureApi = "http://127.0.0.1:5501/api/v1";
test.use({ actionTimeout: 10000 });

test.afterAll(async ({ request }) => {
  const cleanup = await request.post(`${fixtureApi}/__test/operations/cleanup`);
  expect(cleanup.ok()).toBeTruthy();
});

test("operate hours, exceptions, walk-ins and blocks from a narrow admin viewport", async ({ page, browser, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await request.get(`${fixtureApi}/__test/operations`);
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  await page.goto("/admin/login?next=/admin/schedule");
  await page.getByLabel(/^Email/).fill(fixture.email);
  await page.getByLabel(/^Password/).fill(fixture.password);
  await page.getByRole("button", { name: "Sign In as Admin" }).click();
  await expect(page).toHaveURL(/\/admin\/schedule$/);
  await expect(page.getByRole("heading", { name: "Schedule Manager" })).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "Add operating hours" }).click();
  await expect(page.getByRole("heading", { name: "Add operating hours" })).toBeFocused();
  await page.getByRole("combobox", { name: /^Court/ }).selectOption(fixture.courtId);
  await page.getByLabel("Opens at", { exact: false }).fill("00:00");
  await page.getByLabel("Closes at", { exact: false }).fill("23:59");
  await page.getByRole("button", { name: "Save operating hours" }).click();
  await expect(page.getByRole("status")).toContainText("Operating hours saved.");
  const template = page.getByRole("listitem").filter({ hasText: fixture.courtName });
  await template.getByRole("button", { name: "Edit hours" }).click();
  await page.getByLabel("Slot duration").selectOption("30");
  await page.getByRole("button", { name: "Save operating hours" }).click();
  await expect(template).toContainText("30 min");

  await page.getByRole("button", { name: "Add exception" }).click();
  await page.getByLabel("Date", { exact: false }).first().fill(fixture.tomorrow);
  await page.getByRole("combobox", { name: /^Court/ }).selectOption(fixture.courtId);
  await page.getByLabel("Exception type").selectOption("blocked");
  await page.getByLabel("Start time").fill("10:15");
  await page.getByLabel("End time").fill("10:45");
  await page.getByLabel("Reason").fill("Court surface inspection");
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText("Court surface inspection", { exact: true })).toBeVisible();
  const publicSlots = async (date) => {
    const result = await request.get(`${fixtureApi}/venues/${fixture.venueId}/availability?date=${date}`);
    expect(result.ok()).toBeTruthy();
    return (await result.json()).data.courts.find((court) => court.court_id === fixture.courtId).slots;
  };
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "10:00").status).toBe("blocked");
  await page.getByRole("button", { name: "Edit exception" }).click();
  await page.getByLabel("Exception type").selectOption("closed");
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText("Closed all day", { exact: true })).toBeVisible();
  expect(await publicSlots(fixture.tomorrow)).toEqual([]);
  await page.getByRole("button", { name: "Delete exception" }).click();
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("status")).toContainText("Exception deleted.");
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "10:00").status).toBe("available");

  await page.goto("/admin/bookings");
  await page.getByRole("button", { name: "New walk-in" }).click();
  await page.getByRole("button", { name: "Load slots" }).click();
  await page.getByRole("checkbox", { name: fixture.courtName }).check();
  await page.getByLabel("Start time").selectOption("11:00");
  await page.getByLabel("Player name").fill("Browser Walk-In");
  await page.getByLabel("Player mobile number").fill(fixture.playerPhone);
  await page.getByRole("button", { name: "Review cash total" }).click();
  await expect(page.getByRole("status")).toContainText("Cash due");
  await page.getByLabel("Cash received").fill("500");
  await page.getByRole("button", { name: "Record walk-in and cash" }).click();
  await expect(page.getByRole("status")).toContainText("Walk-in and cash payment recorded.");
  await expect(page.getByText("Browser Walk-In", { exact: true }).last()).toBeVisible();
  expect((await publicSlots(fixture.today)).find((slot) => slot.start_time === "11:00").status).toBe("booked");

  await page.getByRole("button", { name: "New court block" }).click();
  await page.getByLabel(/^Date ·/).fill(fixture.tomorrow);
  await page.getByRole("button", { name: "Load slots" }).click();
  await page.getByRole("checkbox", { name: fixture.courtName }).check();
  await page.getByLabel("Start time").selectOption("12:00");
  await page.getByLabel("Reason").fill("Maintenance window");
  await page.getByRole("button", { name: "Apply block" }).click();
  await expect(page.getByRole("status")).toContainText("Court slots blocked.");
  await expect(page.getByText("Maintenance window", { exact: true }).last()).toBeVisible();
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "12:00").status).toBe("blocked");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  const customer = await browser.newPage();
  await customer.goto(`/venues/besa-nagpur/book?date=${fixture.tomorrow}`);
  const court = customer.getByRole("region", { name: new RegExp(fixture.courtName) });
  await expect(court.getByRole("button", { name: /12:00 PM to 12:30 PM.*Closed/ })).toBeDisabled();
  const slot = court.getByRole("button", { name: /^12:30 PM to 1:00 PM$/ });
  await expect(slot).toBeEnabled();
  await slot.click();
  await expect(court.getByRole("button", { name: /12:30 PM to 1:00 PM.*selected/ })).toHaveAttribute("aria-pressed", "true");

  await customer.goto("/login?next=/dashboard/bookings");
  await customer.getByPlaceholder("98765 43210").fill(fixture.playerPhone.slice(3));
  await customer.getByRole("button", { name: /Send OTP/ }).click();
  await customer.getByPlaceholder("123456").fill("123456");
  await customer.getByRole("button", { name: "Verify OTP" }).click();
  await expect(customer).toHaveURL(/\/onboarding\?next=/);
  await customer.getByPlaceholder("Enter your full name").fill("Browser Walk-In");
  await customer.getByRole("button", { name: /Complete Onboarding/ }).click();
  await expect(customer).toHaveURL(/\/dashboard\/bookings$/);
  await expect(customer.getByRole("row").filter({ hasText: fixture.courtName })).toContainText("walk in");
  await customer.close();
});
