import { expect, test } from "@playwright/test";
import { expectConfirmation } from "./confirmation.js";
import { capture } from "./guide-capture.js";
import { COOKIE_NAMES } from "../src/config/auth.config.js";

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

test("operate hours, date exceptions, walk-ins and cancellations", async ({ page, browser, request }) => {
  // This workflow includes the full desktop audit, customer onboarding and
  // walk-in and cancellation workflows.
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
  await expectConfirmation(page, "Operating hours saved.");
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
  const filters = page.getByRole("form", { name: "Daily exception filters" });
  await expect(filters).toBeVisible();
  await expect(filters.getByLabel("From", { exact: true })).toHaveValue(fixture.today);
  await expect(filters.getByLabel("Through", { exact: true })).toHaveValue("");
  await expect(filters.getByRole("combobox", { name: "Court" }).locator("option:checked")).toHaveText("All courts");
  await expect(page.getByText("Upcoming", { exact: true })).toHaveCount(0);
  const addException = page.getByRole("button", { name: "Add exception" });
  await addException.click();
  await expect(addException).toHaveAttribute("aria-expanded", "true");
  const newException = page.getByRole("form", { name: "Add daily exception" });
  await expect(newException).toBeVisible();
  await expect(newException.getByLabel("Date")).toHaveValue(fixture.today);
  await expect(newException.getByLabel("Applies to")).toHaveValue("");
  await expect(newException.getByLabel("What changes?")).toHaveValue("");
  await expect(newException.getByLabel("Start time")).toHaveCount(0);
  await newException.getByLabel("Date").fill(fixture.tomorrow);
  await newException.getByLabel("Applies to").selectOption(fixture.courtId);
  await newException.getByLabel("What changes?").selectOption("blocked");
  await page.getByLabel("Start time").fill("10:15");
  await page.getByLabel("End time").fill("10:45");
  await newException.getByText("Internal note (optional)", { exact: true }).click();
  await newException.getByRole("textbox", { name: "Internal note", exact: true }).fill("Court surface inspection");
  await expect(newException).toContainText(`${fixture.tomorrow} · ${fixture.courtName} · Close for part of the day · 10:15–10:45`);
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: test.info().outputPath("date-exception-desktop.png"), animations: "disabled", fullPage: true });
    await capture(page, "exceptions", newException);
    await page.setViewportSize({ width: 320, height: 640 });
    await expectReachable(page, "Save exception");
    await expectReachable(page, "Filter exceptions");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expectReachable(page, "Save exception");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath("date-exception-mobile.png"), animations: "disabled", fullPage: true });
  if (process.env.ADMIN_DESKTOP_AUDIT === "1") await page.setViewportSize({ width: 1440, height: 900 });
  const customer = await browser.newPage();
  const bookingUrl = `/venues/besa-nagpur/book?date=${fixture.tomorrow}`;
  const court = customer.getByRole("region", { name: new RegExp(fixture.courtName) });
  await customer.goto(bookingUrl);
  const staleSlot = court.getByRole("button", { name: /^10:00 AM to 10:30 AM$/ });
  await expect(staleSlot).toBeEnabled();

  await page.getByRole("button", { name: "Save exception" }).click();
  await expectConfirmation(page, "Exception saved.");
  await expect(newException).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Court surface inspection" })).toBeVisible();
  const publicSlots = async (date) => {
    const result = await request.get(`${fixtureApi}/venues/${fixture.venueId}/availability?date=${date}`);
    expect(result.ok()).toBeTruthy();
    return (await result.json()).data.courts.find((court) => court.court_id === fixture.courtId).slots;
  };
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "10:00").status).toBe("blocked");
  await staleSlot.click();
  await expect(customer.getByRole("alert").filter({ hasText: "A selected court or time range is no longer available." })).toBeVisible();
  await expect(court.getByRole("button", { name: /10:00 AM to 10:30 AM.*Blocked/ })).toBeDisabled();
  await expect(court.getByRole("button", { name: /^10:00 AM to 10:30 AM.*selected/ })).toHaveCount(0);
  await expect(customer.getByText("Court surface inspection", { exact: true })).toHaveCount(0);

  const exceptionUrl = `${fixtureApi}/admin/venues/${fixture.venueId}/exceptions`;
  const access = (await page.context().cookies()).find(({ name }) => name === COOKIE_NAMES.ACCESS_TOKEN);
  const headers = { Authorization: `Bearer ${access.value}` };
  const readException = async (date) => {
    const result = await request.get(exceptionUrl, { headers, params: { from: date, to: date, court_id: fixture.courtId } });
    expect(result.ok()).toBeTruthy();
    return (await result.json()).data[0];
  };
  const original = await readException(fixture.tomorrow);
  const exception = page.getByRole("listitem").filter({ hasText: fixture.courtName });
  await exception.getByRole("button", { name: "Edit exception" }).click();
  const editException = exception.getByRole("form", { name: "Edit daily exception" });
  await expect(editException).toBeVisible();
  await editException.getByRole("button", { name: "Save exception" }).click();
  await expect(editException).toHaveCount(0);
  expect((await readException(fixture.tomorrow)).updated_at).toBe(original.updated_at);

  await exception.getByRole("button", { name: "Edit exception" }).click();
  await editException.getByLabel("What changes?").selectOption("modified_hours");
  await page.getByLabel("Opens at", { exact: false }).fill("10:00");
  await page.getByLabel("Closes at", { exact: false }).fill("14:00");
  const concurrent = await request.patch(exceptionUrl + "/" + original.id, { headers, data: {
    expected_updated_at: original.updated_at, exception_date: fixture.today, reason: "Updated by another operator",
  } });
  expect(concurrent.status()).toBe(200);
  await editException.getByRole("button", { name: "Save exception" }).click();
  await expect(editException.getByRole("button", { name: "Save exception" })).toBeDisabled();
  await page.getByRole("button", { name: "Review latest exception" }).click();
  await expect(page.getByRole("heading", { name: "Latest exception" })).toBeFocused();
  await expect(page.getByText("Internal note: Updated by another operator", { exact: true })).toBeVisible();
  await expect(editException.getByLabel("Closes at")).toHaveValue("14:00");
  await page.getByRole("button", { name: "Apply my changes to latest" }).click();
  await expect(editException.getByLabel("Date")).toHaveValue(fixture.today);
  await editException.getByLabel("Date").fill(fixture.tomorrow);
  await capture(page, "exception-hours", editException);
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText("Change operating hours · 10:00–14:00", { exact: true })).toBeVisible();
  expect((await readException(fixture.tomorrow)).reason).toBe("Updated by another operator");
  const modifiedSlots = await publicSlots(fixture.tomorrow);
  expect(modifiedSlots[0].start_time).toBe("10:00");
  expect(modifiedSlots.at(-1).end_time).toBe("14:00");
  await customer.reload();
  await expect(court.getByText("Modified hours", { exact: true })).toBeVisible();
  await expect(court).toContainText("10:00 AM–2:00 PM");
  await expect(court.getByRole("button", { name: /^9:30 AM to 10:00 AM/ })).toHaveCount(0);
  await exception.getByRole("button", { name: "Edit exception" }).click();
  await page.getByLabel("What changes?").selectOption("closed");
  await expect(editException.getByLabel("Opens at")).toHaveCount(0);
  await capture(page, "exception-closed", editException);
  await page.getByRole("button", { name: "Save exception" }).click();
  await expect(page.getByText("Close for the day", { exact: true })).toBeVisible();
  expect(await publicSlots(fixture.tomorrow)).toEqual([]);
  await customer.reload();
  await expect(court.getByText("Closed", { exact: true })).toBeVisible();
  const firstCourt = customer.getByRole("region", { name: /^Court 1/ });
  await expect(firstCourt.getByRole("button", { name: /^10:00 AM to 11:00 AM$/ })).toBeEnabled();
  const deleteException = exception.getByRole("button", { name: "Delete exception" });
  await deleteException.click();
  const confirmation = exception.getByRole("form", { name: "Delete exception" });
  await expect(confirmation).toBeVisible();
  await capture(page, "exception-delete", confirmation);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(deleteException).toBeFocused();
  await deleteException.click();
  await confirmation.getByRole("button", { name: "Confirm deletion" }).click();
  await expectConfirmation(page, "Exception deleted.");
  await expect(page.getByRole("heading", { name: "Date exceptions", exact: true })).toBeFocused();
  expect((await publicSlots(fixture.tomorrow)).find((slot) => slot.start_time === "10:00").status).toBe("available");

  const venueExceptionNote = "Synthetic venue hours";
  try {
    await addException.click();
    await newException.getByLabel("Date").fill(fixture.tomorrow);
    await newException.getByLabel("Applies to").selectOption("all");
    await newException.getByLabel("What changes?").selectOption("modified_hours");
    await newException.getByLabel("Opens at").fill("10:00");
    await newException.getByLabel("Closes at").fill("10:20");
    await newException.getByText("Internal note (optional)", { exact: true }).click();
    await newException.getByRole("textbox", { name: "Internal note", exact: true }).fill(venueExceptionNote);
    await expect(newException).toContainText(`${fixture.tomorrow} · All courts · Change operating hours · 10:00–10:20`);
    await newException.getByRole("button", { name: "Save exception" }).click();
    await expect(newException.getByText("Leave enough time for at least one full slot on an affected court.")).toBeVisible();
    await newException.getByLabel("Closes at").fill("10:30");
    await newException.getByRole("button", { name: "Save exception" }).click();
    const venueException = page.getByRole("listitem").filter({ hasText: venueExceptionNote });
    await expect(venueException.getByText(/No full slot fits for Court 1 \(60 min\)/)).toBeVisible();

    await customer.reload();
    await expect(court.getByText("Modified hours", { exact: true })).toBeVisible();
    await expect(firstCourt.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(firstCourt).toContainText("too short for a 60-minute booking");
    await expect(firstCourt.getByRole("button")).toHaveCount(0);
    await court.getByRole("button", { name: /^10:00 AM to 10:30 AM$/ }).click();
    await expect(court.getByRole("button", { name: /10:00 AM to 10:30 AM.*selected/ })).toHaveAttribute("aria-pressed", "true");

    await venueException.getByRole("button", { name: "Edit exception" }).click();
    const editVenueException = venueException.getByRole("form", { name: "Edit daily exception" });
    await editVenueException.getByLabel("What changes?").selectOption("closed");
    await editVenueException.getByRole("button", { name: "Save exception" }).click();
    await expect(venueException.getByText("Close for the day", { exact: true })).toBeVisible();
    await customer.reload();
    await expect(customer.getByText("Venue closed on this date", { exact: true })).toBeVisible();
    const datePicker = customer.getByRole("group", { name: "Select booking date" });
    await datePicker.getByRole("button").first().click();
    await expect(customer).toHaveURL(new RegExp("date=" + fixture.today));
    await expect(customer.getByText("Venue closed on this date", { exact: true })).toHaveCount(0);
    await expect(court.getByRole("button", { name: /^12:00 PM to 12:30 PM$/ })).toBeEnabled();
  } finally {
    const lookup = await request.get(exceptionUrl, { headers, params: { from: fixture.today, to: fixture.tomorrow } });
    expect(lookup.ok()).toBeTruthy();
    const saved = (await lookup.json()).data.find(({ reason }) => reason === venueExceptionNote);
    if (saved) {
      const cleanup = await request.delete(exceptionUrl + "/" + saved.id, {
        headers, params: { expected_updated_at: saved.updated_at },
      });
      expect(cleanup.status()).toBe(204);
    }
  }

  const replacement = await request.post(exceptionUrl, { headers, data: {
    exception_date: fixture.tomorrow, exception_type: "closed", court_id: fixture.courtId,
  } });
  expect(replacement.status()).toBe(201);
  const removed = (await replacement.json()).data;
  await page.reload();
  await deleteException.click();
  const deletion = await request.delete(exceptionUrl + "/" + removed.id, {
    headers, params: { expected_updated_at: removed.updated_at },
  });
  expect(deletion.status()).toBe(204);
  await confirmation.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByText("This exception is no longer available.")).toBeVisible();
  await expect(confirmation.getByRole("button", { name: "Confirm deletion" })).toBeDisabled();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(exception).toHaveCount(0);

  await filters.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
  await filters.getByLabel("Through", { exact: true }).fill(fixture.today);
  await filters.getByRole("button", { name: "Filter exceptions" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose an end date on or after the start date." })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Date exceptions" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
  await page.getByRole("button", { name: "Filter exceptions" }).click();
  await expect(page.getByText("No exceptions match these dates.")).toBeVisible();
  await expect(filters.getByLabel("From", { exact: true })).toHaveValue(fixture.tomorrow);
  await expect(filters.getByLabel("Through", { exact: true })).toHaveValue(fixture.tomorrow);
  await page.getByRole("link", { name: "All dates", exact: true }).click();
  await expect(filters.getByRole("link", { name: "All dates" })).toHaveCount(0);
  await expect(filters.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(filters.getByLabel("Through", { exact: true })).toHaveValue("");

  await page.goto("/admin/bookings");
  const listTab = page.getByRole("tab", { name: "Booking list" });
  const actionsTab = page.getByRole("tab", { name: "Walk-in booking" });
  const walkIn = page.getByRole("form", { name: "Record walk-in" });
  await expect(page.getByRole("tablist", { name: "Booking operations" }).getByRole("tab"))
    .toHaveText(["Booking list", "Walk-in booking"]);
  await expect(listTab).toHaveAttribute("aria-selected", "true");
  await expect(walkIn).toBeHidden();
  await listTab.press("ArrowRight");
  await expect(actionsTab).toBeFocused();
  await expect(actionsTab).toHaveAttribute("aria-selected", "true");
  await expect(walkIn).toBeVisible();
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

  await page.goto("/admin/bookings?tab=blocks");
  await expect(listTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Court blocks" })).toHaveCount(0);
  await page.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.today);
  await page.getByRole("button", { name: "Filter bookings" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose an end date on or after the start date." })).toBeVisible();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(fixture.tomorrow);
  await page.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
  await page.getByRole("button", { name: "Filter bookings" }).click();
  await expect(page.getByText("No matching bookings")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Through", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  await customer.goto(bookingUrl);
  await expect(court.getByRole("button", { name: /^12:00 PM to 12:30 PM$/ })).toBeEnabled();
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
  await type.selectOption("walk_in");
  await expect(status.locator("option[value=confirmed]")).toHaveCount(0);
  await group.selectOption("live_holds");
  await expect(type).toHaveValue("");
  await expect(status).toBeDisabled();
  await group.selectOption("all");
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
  await customer.goto("/admin/bookings?tab=blocks");
  await expect(customer).toHaveURL(/\/admin\/login/);
  await customer.goto("/admin/documentation");
  await expect(customer).toHaveURL(/\/admin\/login/);
  await customer.close();
});
