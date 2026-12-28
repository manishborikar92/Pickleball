import { expect, test } from "@playwright/test";
import { capture } from "./guide-capture.js";

const fixtureApi = "http://127.0.0.1:5501/api/v1";
test.use({ actionTimeout: 10000 });

async function expectReachable(page, name) {
  const control = page.getByRole("button", { name, exact: true });
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeInViewport();
  expect(await control.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })).toBe(true);
}

test.afterAll(async ({ request }) => {
  const cleanup = await request.post(`${fixtureApi}/__test/operations/cleanup`);
  expect(cleanup.ok()).toBeTruthy();
});

test("operate hours, exceptions, walk-ins, cancellations and block releases", async ({ page, browser, request }) => {
  // This workflow includes the full desktop audit, customer onboarding and
  // two additional booking mutations beyond the original schedule coverage.
  test.setTimeout(180_000);
  await page.setViewportSize(process.env.ADMIN_DESKTOP_AUDIT === "1" ? { width: 1440, height: 900 } : { width: 390, height: 844 });
  const response = await request.get(`${fixtureApi}/__test/operations`);
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  await page.goto("/admin/login?next=/admin/schedule");
  await page.getByLabel(/^Email/).fill(fixture.email);
  await page.getByLabel(/^Password/).fill(fixture.password);
  await page.getByRole("button", { name: "Sign In as Admin" }).click();
  await expect(page).toHaveURL(/\/admin\/schedule$/);
  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible({ timeout: 10000 });

  const addHours = page.getByRole("button", { name: "Add operating hours" });
  await addHours.click();
  await expect(addHours).toHaveAttribute("aria-expanded", "true");
  await expect(addHours.locator("xpath=ancestor::section[1]").getByRole("form", { name: "Add operating hours" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Add operating hours" })).toBeFocused();
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") {
    for (const viewport of [{ width: 320, height: 640 }, { width: 360, height: 740 }, { width: 820, height: 700 }, { width: 1440, height: 731 }]) {
      await page.setViewportSize(viewport);
      await expectReachable(page, "Save operating hours");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.getByRole("form", { name: "Add operating hours" }).getByRole("combobox", { name: /^Court/ }).selectOption(fixture.courtId);
  await page.getByLabel("Opens at", { exact: false }).fill("00:00");
  await page.getByLabel("Closes at", { exact: false }).fill("23:59");
  await capture(page, "hours", page.getByRole("form", { name: "Add operating hours" }));
  await page.getByRole("button", { name: "Save operating hours" }).click();
  await expect(page.getByRole("status")).toContainText("Operating hours saved.");
  await expect(addHours).toBeFocused();
  const template = page.getByRole("listitem").filter({ hasText: fixture.courtName });
  const editHours = template.getByRole("button", { name: "Edit hours" });
  const summary = template.getByText(/· \d+ min$/);
  await editHours.click();
  await expect(editHours).toHaveAttribute("aria-expanded", "true");
  await expect(template.getByRole("form", { name: "Edit operating hours" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectReachable(page, "Save operating hours");
  await page.screenshot({ path: test.info().outputPath("weekly-hours-mobile.png"), animations: "disabled" });
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("Slot duration").selectOption("30");
  await page.getByRole("button", { name: "Save operating hours" }).click();
  await expect(summary).toContainText("30 min");
  await expect(editHours).toBeFocused();
  await page.reload();
  await expect(summary).toContainText("30 min");
  await template.getByRole("button", { name: "Edit hours" }).click();
  await page.getByRole("checkbox", { name: "Active template" }).uncheck();
  await page.getByRole("button", { name: "Save operating hours" }).click();
  await expect(template).toContainText("Inactive");
  await template.getByRole("button", { name: "Edit hours" }).click();
  await page.getByRole("checkbox", { name: "Active template" }).check();
  await page.getByRole("button", { name: "Save operating hours" }).click();
  await expect(template).not.toContainText("Inactive", { timeout: 15000 });
  await expect(editHours).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("tab", { name: "Date exceptions" }).click();
  const addException = page.getByRole("button", { name: "Add exception" });
  await addException.click();
  await expect(addException).toHaveAttribute("aria-expanded", "true");
  await expect(addException.locator("xpath=ancestor::section[1]").getByRole("form", { name: "Add daily exception" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Daily exception filters" })).toBeVisible();
  await page.getByRole("form", { name: "Add daily exception" }).getByLabel("Date").fill(fixture.tomorrow);
  await page.getByRole("form", { name: "Add daily exception" }).getByRole("combobox", { name: /^Court/ }).selectOption(fixture.courtId);
  await page.getByLabel("Exception type").selectOption("blocked");
  await page.getByLabel("Start time").fill("10:15");
  await page.getByLabel("End time").fill("10:45");
  await page.getByLabel("Reason").fill("Court surface inspection");
  await capture(page, "exceptions", page.getByRole("form", { name: "Add daily exception" }));
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText("Court surface inspection", { exact: true })).toBeVisible();
  const publicSlots = async (date) => {
    const result = await request.get(`${fixtureApi}/venues/${fixture.venueId}/availability?date=${date}`);
    expect(result.ok()).toBeTruthy();
    return (await result.json()).data.courts.find((court) => court.court_id === fixture.courtId).slots;
  };
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "10:00").status).toBe("blocked");
  const exception = page.getByRole("listitem").filter({ hasText: "Court surface inspection" });
  await exception.getByRole("button", { name: "Edit exception" }).click();
  const editException = exception.getByRole("form", { name: "Edit daily exception" });
  await expect(editException).toBeVisible();
  await editException.getByLabel("Exception type").selectOption("modified_hours");
  await page.getByLabel("Opens at", { exact: false }).fill("10:00");
  await page.getByLabel("Closes at", { exact: false }).fill("14:00");
  await capture(page, "exception-hours", editException);
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText(/Modified operating hours · 10:00–14:00/)).toBeVisible();
  const modifiedSlots = await publicSlots(fixture.tomorrow);
  expect(modifiedSlots[0].start_time).toBe("10:00");
  expect(modifiedSlots.at(-1).end_time).toBe("14:00");
  await page.getByRole("listitem").filter({ hasText: "Court surface inspection" }).getByRole("button", { name: "Edit exception" }).click();
  await page.getByLabel("Exception type").selectOption("closed");
  await capture(page, "exception-closed", editException);
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText("Full-day closure", { exact: true })).toBeVisible();
  expect(await publicSlots(fixture.tomorrow)).toEqual([]);
  const deleteException = exception.getByRole("button", { name: "Delete exception" });
  await deleteException.click();
  const confirmation = exception.getByRole("form", { name: "Delete exception" });
  await expect(confirmation).toBeVisible();
  await capture(page, "exception-delete", confirmation);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(deleteException).toBeFocused();
  await deleteException.click();
  await confirmation.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("status")).toContainText("Exception deleted.");
  await expect(page.getByRole("heading", { name: "Date exceptions", exact: true })).toBeFocused();
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "10:00").status).toBe("available");

  await page.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.today);
  await page.getByRole("button", { name: "Filter exceptions" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose an end date on or after the start date." })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Date exceptions" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
  await page.getByRole("button", { name: "Filter exceptions" }).click();
  await expect(page.getByText("No exceptions match these dates.")).toBeVisible();

  await page.goto("/admin/bookings");
  const listTab = page.getByRole("tab", { name: "Booking list" });
  const actionsTab = page.getByRole("tab", { name: "Walk-in booking" });
  const walkIn = page.getByRole("form", { name: "Record walk-in" });
  const courtBlock = page.getByRole("form", { name: "Block court slots" });
  await expect(page.getByRole("tablist", { name: "Booking operations" }).getByRole("tab"))
    .toHaveText(["Booking list", "Walk-in booking", "Court blocks"]);
  await expect(listTab).toHaveAttribute("aria-selected", "true");
  await expect(walkIn).toBeHidden();
  await expect(courtBlock).toBeHidden();
  await listTab.press("ArrowRight");
  await expect(actionsTab).toBeFocused();
  await expect(actionsTab).toHaveAttribute("aria-selected", "true");
  await expect(walkIn).toBeVisible();
  await expect(courtBlock).toBeHidden();
  await expect(page.getByRole("button", { name: "Filter bookings" })).toBeHidden();
  await actionsTab.press("Home");
  await expect(listTab).toBeFocused();
  await expect(page.getByRole("button", { name: "Filter bookings" })).toBeVisible();
  await page.goBack();
  await expect(walkIn).toBeVisible();
  await walkIn.getByLabel("Player name").fill("Browser Walk-In");
  await expect(walkIn.getByRole("checkbox", { name: fixture.courtName })).toBeVisible();
  await walkIn.getByRole("checkbox", { name: fixture.courtName }).check();
  await walkIn.getByLabel("Start time").selectOption("11:00");
  await walkIn.getByLabel("Player mobile number").fill(fixture.playerPhone);
  await page.getByRole("button", { name: "Review cash total" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cash due" })).toBeVisible();
  await page.getByLabel("Cash received").fill("500");
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") {
    for (const viewport of [{ width: 360, height: 740 }, { width: 820, height: 700 }, { width: 1440, height: 731 }]) {
      await page.setViewportSize(viewport);
      await expectReachable(page, "Record walk-in and cash");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.getByRole("button", { name: "Record walk-in and cash" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Walk-in and cash payment recorded." })).toBeVisible();
  await listTab.click();
  await expect(page.getByText("Browser Walk-In", { exact: true }).filter({ visible: true })).toBeVisible();
  expect((await publicSlots(fixture.today)).find((slot) => slot.start_time === "11:00").status).toBe("booked");

  const openBlock = async (tab, reason) => {
    await tab.getByRole("tab", { name: "Court blocks" }).click();
    await tab.getByRole("button", { name: "Block court slots" }).click();
    const panel = tab.getByRole("form", { name: "Block court slots" });
    await panel.getByLabel(/^Date ·/).fill(fixture.tomorrow);
    await expect(panel.getByRole("checkbox", { name: fixture.courtName })).toBeVisible();
    await panel.getByRole("checkbox", { name: fixture.courtName }).check();
    await panel.getByLabel("Start time").selectOption("12:00");
    await panel.getByLabel("Reason").fill(reason);
    return panel;
  };
  const stale = await page.context().newPage();
  await stale.goto("/admin/bookings");
  const staleBlock = await openBlock(stale, "A second operator's block");
  await openBlock(page, "Maintenance window");
  await capture(page, "blocks", page.getByRole("form", { name: "Block court slots" }));
  await page.getByRole("button", { name: "Confirm block" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Court slots blocked." })).toBeVisible();
  await expect(page.getByText("Maintenance window", { exact: true }).filter({ visible: true })).toBeVisible();
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "12:00").status).toBe("blocked");
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") {
    await page.setViewportSize({ width: 820, height: 700 });
    await expect(page.getByRole("table").getByText("Maintenance window", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("table")).toBeVisible();
  }
  const blockTrigger = page.getByRole("button", { name: "Block court slots" });
  await blockTrigger.click();
  await expect(blockTrigger).toHaveAttribute("aria-expanded", "true");
  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await expect(courtBlock).toBeVisible();
    await expect(page.getByRole("button", { name: "Filter blocks" })).toBeVisible();
    await expect(page.getByText("Maintenance window", { exact: true }).filter({ visible: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: test.info().outputPath("court-blocks-desktop.png"), fullPage: true, animations: "disabled" });
  await courtBlock.getByRole("button", { name: "Cancel" }).click();
  await expect(blockTrigger).toBeFocused();
  await stale.getByRole("button", { name: "Confirm block" }).click();
  await expect(stale.getByRole("alert").filter({ hasText: /slots?.*(?:unavailable|not available)/i })).toBeVisible();
  await expect(stale.getByLabel("Reason")).toHaveValue("A second operator's block");
  await expect(staleBlock.getByLabel("Start time").locator('option[value="12:00"]')).toBeDisabled();
  await staleBlock.getByRole("button", { name: "Cancel" }).click();
  await expect(stale.getByRole("button", { name: "Block court slots" })).toBeFocused();
  await stale.getByRole("button", { name: "Block court slots" }).click();
  await expect(stale.getByRole("form", { name: "Block court slots" }).getByLabel("Reason")).toHaveValue("");
  await stale.close();
  await page.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.today);
  await page.getByRole("button", { name: "Filter blocks" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose an end date on or after the start date." })).toBeVisible();
  await expect(actionsTab).toBeVisible();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
  await page.getByRole("button", { name: "Filter blocks" }).click();
  await expect(page.getByText("Maintenance window", { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Through", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  const customer = await browser.newPage();
  await customer.goto(`/venues/besa-nagpur/book?date=${fixture.tomorrow}`);
  const court = customer.getByRole("region", { name: new RegExp(fixture.courtName) });
  await expect(court.getByRole("button", { name: /12:00 PM to 12:30 PM.*Closed/ })).toBeDisabled();
  const slot = court.getByRole("button", { name: /^12:30 PM to 1:00 PM$/ });
  await expect(slot).toBeEnabled();
  await slot.click();
  await expect(court.getByRole("button", { name: /12:30 PM to 1:00 PM.*selected/ })).toHaveAttribute("aria-pressed", "true");
  await expect(customer.getByText("1 slot · 30 min", { exact: true })).toBeVisible();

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
  await page.goto("/admin/overview");
  await expect(page.getByRole("heading", { name: "Admin Command Center" })).toBeVisible();
  await expect(page.getByText("Revenue Today", { exact: true }).locator("..")).toContainText("500");
  await expect(page.getByText("Browser Walk-In", { exact: true }).filter({ visible: true })).toBeVisible();
  await page.goto("/admin/bookings");
  const group = page.getByRole("combobox", { name: "Show" });
  const type = page.getByRole("combobox", { name: "Type", exact: true });
  const status = page.getByRole("combobox", { name: "Status", exact: true });
  await group.selectOption("all");
  await type.selectOption("admin_block");
  await expect(status.locator("option[value=confirmed]")).toHaveCount(0);
  await group.selectOption("live_holds");
  await expect(type).toHaveValue("");
  await expect(status).toBeDisabled();
  await group.selectOption("customer");
  await page.getByLabel("Court", { exact: true }).selectOption(fixture.courtId);
  await page.getByRole("button", { name: "Filter bookings" }).click();
  const cancel = page.getByRole("button", { name: "Cancel booking", exact: true });
  await cancel.click();
  const dialog = page.getByRole("dialog", { name: "Cancel booking" });
  await expect(dialog).toContainText("500");
  await dialog.getByRole("button", { name: "Keep booking" }).click();
  await expect(cancel).toBeFocused();
  await cancel.click();
  await dialog.getByLabel("Cancellation reason").fill("Facility maintenance");
  await capture(page, "cancellation", dialog);
  await dialog.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Booking cancelled." })).toContainText("500");
  await expect(cancel).toHaveCount(0);
  expect((await publicSlots(fixture.today)).find((slot) => slot.start_time === "11:00").status).toBe("available");
  await customer.reload();
  await expect(customer.getByRole("row").filter({ hasText: fixture.courtName })).toContainText("cancelled");
  await customer.goto("/dashboard/wallet");
  await expect(customer.getByText("Facility maintenance", { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole("tab", { name: "Court blocks" }).click();
  await blockTrigger.click();
  await courtBlock.getByLabel(/^Date ·/).fill(fixture.tomorrow);
  await courtBlock.getByRole("checkbox", { name: fixture.courtName }).check();
  await courtBlock.getByLabel("Reason").fill("Second block draft");
  const releasedSlot = courtBlock.getByLabel("Start time").locator('option[value="12:00"]');
  await expect(releasedSlot).toBeDisabled();
  await page.getByRole("button", { name: "Release block" }).click();
  await capture(page, "release", page.getByRole("dialog", { name: "Release court block" }));
  await page.getByRole("dialog", { name: "Release court block" }).getByRole("button", { name: "Confirm release" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Court block released." })).toBeVisible();
  await expect(releasedSlot).toBeEnabled();
  await expect(courtBlock.getByLabel("Reason")).toHaveValue("Second block draft");
  await courtBlock.getByRole("button", { name: "Cancel" }).click();
  await group.selectOption("released_blocks");
  await page.getByRole("button", { name: "Filter blocks" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Maintenance window" })).toContainText("Released");
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "12:00").status).toBe("available");
  await customer.goto("/admin/bookings");
  await expect(customer).toHaveURL(/\/admin\/login/);
  await customer.goto("/admin/documentation");
  await expect(customer).toHaveURL(/\/admin\/login/);
  await customer.close();
});
