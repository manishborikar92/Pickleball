import { expect, test } from "@playwright/test";
import { expectConfirmation } from "./confirmation.js";
import { capture } from "./guide-capture.js";
import { COOKIE_NAMES } from "../src/config/auth.config.js";

const fixtureApi = "http://127.0.0.1:5501/api/v1/__test/pricing";
const baseURL = "http://127.0.0.1:5500";
test.use({ actionTimeout: 10000, trace: "retain-on-failure" });

async function openPricing(page, actor) {
  await page.context().addCookies([
    { name: COOKIE_NAMES.ACCESS_TOKEN, value: actor.token, url: baseURL, httpOnly: true },
    { name: COOKIE_NAMES.ADMIN_ROLE, value: actor.role, url: baseURL },
  ]);
  await page.goto("/admin/pricing");
}

test.afterEach(async ({ request }) => { expect((await request.post(`${fixtureApi}/cleanup`)).ok()).toBe(true); });

test("deleting the last rule on a page refreshes the list after a lost response", async ({ page, request }) => {
  test.setTimeout(120000);
  const fixture = await (await request.get(fixtureApi)).json();
  const endpoint = `http://127.0.0.1:5501/api/v1/admin/venues/${fixture.venueId}/pricing-rules`;
  const headers = { Authorization: `Bearer ${fixture.manager.token}` };
  for (let index = 0; index <= 20; index++) {
    const response = await request.post(endpoint, { headers, data: {
      name: `${fixture.prefix} rule ${index}`, priority: -index, is_active: false,
      rule: { type: "court_modifier", adjustment_type: "flat", value: 25 },
    } });
    expect(response.status()).toBe(201);
  }
  await openPricing(page, fixture.manager);
  await page.goto("/admin/pricing?tab=rules&page=2");
  const rules = page.getByRole("region", { name: "Price adjustments" });
  await expect(rules.getByRole("listitem")).toHaveCount(1);
  await rules.getByRole("button", { name: /Delete rule/ }).click();
  const dialog = page.getByRole("dialog", { name: "Delete rule" });
  // Let the server complete the write, then drop its response before the browser sees it.
  const pricingRoute = "**/admin/pricing**";
  const dropActionResponse = async route => {
    const action = route.request();
    if (action.method() !== "POST") return route.continue();
    try {
      await request.fetch(action.url(), {
        method: action.method(), headers: await action.allHeaders(), data: action.postDataBuffer(), maxRedirects: 0,
      });
    } finally {
      await route.abort("connectionreset");
      await page.unroute(pricingRoute, dropActionResponse);
    }
  };
  await page.route(pricingRoute, dropActionResponse);
  await dialog.getByRole("button", { name: "Delete rule" }).click();
  await expect(rules.getByRole("alert")).toContainText("Could not confirm deletion");
  await expect(rules.getByRole("listitem")).toHaveCount(20);
  await expect(page).toHaveURL(/tab=rules&page=1$/);
  await expect(rules).not.toContainText(`${fixture.prefix} rule 20`);

  const first = (await (await request.get(endpoint, { headers })).json()).data[0];
  const trigger = rules.getByRole("button", { name: "Delete rule " + first.name, exact: true });
  await trigger.click();
  const removed = await request.delete(endpoint + "/" + first.id, { headers, params: { expected_updated_at: first.updated_at } });
  expect(removed.status()).toBe(204);
  await dialog.getByRole("button", { name: "Delete rule" }).click();
  await expect(rules.getByRole("alert")).toContainText("Pricing rule not found");
  await expect(trigger).toHaveCount(0);
  await expect(rules.getByRole("listitem")).toHaveCount(19);
});

test("manage and reorder pricing, redeem online and in cash, and recover from coupon errors", async ({ page, browser, request }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await request.get(fixtureApi);
  expect(response.ok()).toBe(true);
  const fixture = await response.json();
  const online = `${fixture.prefix}-FREE`;
  const cash = `${fixture.prefix}-CASH`;
  await openPricing(page, fixture.manager);
  await expect(page).toHaveURL(/\/admin\/pricing$/);
  await expect(page.getByRole("tab")).toHaveText(["Base rates", "Price adjustments", "Coupons"]);
  const rates = page.getByRole("region", { name: "Base rates" });
  const repair = rates.getByRole("listitem").filter({ hasText: "Offline court needing a rate" });
  await expect(repair).toContainText("Missing base rate");
  await repair.getByRole("button", { name: /Set rate/ }).click();
  await repair.getByLabel("₹ per slot").fill("550");
  await repair.getByRole("button", { name: "Save rate" }).click();
  await expect(repair).toContainText("₹550 per slot");
  const rate = rates.getByRole("listitem").filter({ hasText: fixture.courtName });
  const trigger = rate.getByRole("button", { name: /Edit rate/ });
  const preview = page.getByRole("region", { name: "Effective price preview" });
  await expect(rate).toContainText("₹500 per slot");
  await preview.getByLabel("Court").selectOption({ label: fixture.courtName });
  await preview.getByLabel("Date").fill("2024-02-29");
  await preview.getByLabel("Start time").fill("23:59");
  await preview.getByRole("button", { name: "Preview price" }).click();
  await expect(preview).toContainText("Effective price per slot₹500");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const stale = await page.context().newPage();
  await stale.goto("/admin/pricing");
  const staleRate = stale.getByRole("listitem").filter({ hasText: fixture.courtName });
  await staleRate.getByRole("button", { name: /Edit rate/ }).click();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(rate.getByRole("heading")).toBeFocused();
  const field = rate.getByLabel("₹ per slot");
  await field.fill("0");
  await rate.getByRole("button", { name: "Save rate" }).click();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.fill("600.25");
  await rate.getByRole("button", { name: "Save rate" }).click();
  await expect(rate).toContainText("₹600.25 per slot");
  await expectConfirmation(page, "Base rate saved at ₹600.25 per slot.");
  await expect(trigger).toBeFocused();
  await expect(preview).not.toContainText("Effective price per slot");
  await staleRate.getByLabel("₹ per slot").fill("700");
  await staleRate.getByRole("button", { name: "Save rate" }).click();
  await staleRate.getByRole("button", { name: "Reload latest rates" }).click();
  await expect(staleRate).toContainText("₹600.25 per slot");
  await stale.close();
  await preview.getByRole("button", { name: "Preview price" }).click();
  await expect(preview).toContainText("Effective price per slot₹600.25");
  await trigger.click();
  await field.fill("500");
  await rate.getByRole("button", { name: "Save rate" }).click();
  await expect(rate).toContainText("₹500 per slot");
  await page.getByRole("tab", { name: "Coupons" }).click();
  const coupons = page.getByRole("region", { name: "Coupons" });
  const rules = page.getByRole("region", { name: "Price adjustments" });
  await expect(coupons.getByText("No coupons on this page.")).toBeVisible();

  const couponEditor = async (code, discount, kind = "percentage") => {
    await coupons.getByRole("button", { name: "Add coupon" }).focus();
    await page.keyboard.press("Enter");
    const editor = coupons.getByRole("form", { name: "Add coupon" });
    await expect(editor.getByRole("heading")).toBeFocused();
    await expect(coupons.getByRole("button", { name: "Add coupon" })).toHaveAttribute("aria-expanded", "true");
    await editor.getByLabel("Coupon code").fill(code.toLowerCase());
    await editor.getByLabel("Discount type").selectOption(kind);
    await editor.getByLabel("Discount value").fill(discount);
    await editor.getByLabel("Total use limit").fill("1");
    return editor;
  };
  let editor = await couponEditor(online, "101");
  await editor.getByRole("button", { name: "Save coupon" }).click();
  await expect(editor.getByText("A percentage discount must be 100% or less.")).toBeVisible();
  await editor.getByLabel("Discount value").fill("100");
  if (process.env.ADMIN_GUIDE_CAPTURE === "1") {
    await page.setViewportSize({ width: 1440, height: 900 });
    await editor.getByLabel("Discount value").fill("101");
    await capture(page, "coupon-error", editor);
    await editor.getByLabel("Discount value").fill("100");
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await editor.getByRole("button", { name: "Save coupon" }).click();
  await expectConfirmation(page, "Coupon created.");
  await expect(coupons.getByRole("listitem").filter({ hasText: online })).toContainText("Active");
  await coupons.getByRole("button", { name: `Deactivate ${online}` }).click();
  await expect(coupons.getByRole("button", { name: `Activate ${online}` })).toBeVisible();
  await expectConfirmation(page, "Coupon deactivated.");
  await coupons.getByRole("button", { name: `Activate ${online}` }).click();
  await expect(coupons.getByRole("button", { name: `Deactivate ${online}` })).toBeVisible();
  await expectConfirmation(page, "Coupon activated.");
  editor = await couponEditor(cash, "100", "flat");
  if (process.env.ADMIN_GUIDE_CAPTURE === "1") {
    await page.setViewportSize({ width: 1440, height: 900 });
    await capture(page, "coupons", editor);
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await editor.getByRole("button", { name: "Save coupon" }).click();
  const cashCoupon = coupons.getByRole("listitem").filter({ hasText: cash });
  await cashCoupon.getByRole("button", { name: `Edit ${cash}` }).click();
  const couponEdit = cashCoupon.getByRole("form", { name: "Edit coupon" });
  await expect(couponEdit).toBeVisible();
  await couponEdit.getByLabel("Discount value").fill("150");
  await coupons.getByRole("button", { name: "Save coupon" }).click();
  await expect(coupons.getByRole("listitem").filter({ hasText: cash })).toContainText("150.00");

  await page.getByRole("tab", { name: "Price adjustments" }).click();
  const firstRule = `${fixture.prefix} first`;
  const secondRule = `${fixture.prefix} second`;
  const add = rules.getByRole("button", { name: "Add adjustment" });
  const form = rules.getByRole("form", { name: "Add adjustment" });
  const edit = rules.getByRole("form", { name: "Edit adjustment" });
  const row = name => rules.getByRole("listitem").filter({ hasText: name });
  const button = (name, action) => row(name).getByRole("button", { name: action + " " + name });
  const dialog = page.getByRole("dialog", { name: "Delete rule" });
  const confirm = dialog.getByRole("button", { name: "Delete rule" });
  const checkWidth = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await add.click();
  await expect(form.getByLabel("Rule type")).toHaveCount(0);
  await expect(form).toContainText("All courts · Every day · All day");
  await expect(form.getByLabel("Court environment")).toBeHidden();
  await form.getByRole("textbox", { name: "Name", exact: true }).fill(firstRule);
  await form.getByLabel("Unit").selectOption("flat");
  await form.getByLabel("Amount").fill("0");
  await form.getByRole("button", { name: "Save adjustment" }).click();
  await expect(form.getByLabel("Amount")).toBeFocused();
  await form.getByLabel("Amount").fill("50");
  await checkWidth();
  await form.getByRole("button", { name: "Save adjustment" }).click();
  await expect(row(firstRule)).toContainText("Active");
  await expect(row(firstRule)).toContainText("+₹50");

  await page.setViewportSize({ width: 768, height: 1024 });
  await add.click();
  await form.getByRole("textbox", { name: "Name", exact: true }).fill(secondRule);
  await form.getByLabel("Change").selectOption("reduce");
  await form.getByLabel("Amount").fill("10");
  await form.getByLabel("Applies to").selectOption({ label: fixture.courtName });
  await form.getByLabel("Schedule").selectOption("selected");
  await form.getByLabel("Limit to a time window").check();
  await form.getByLabel("Start time").fill("09:00");
  await form.getByLabel("End time").fill("11:00");
  await expect(form).toContainText("Timed discount");
  expect(await form.getByLabel("End time").evaluate(el => el.validity.valid)).toBe(true);
  await form.getByRole("button", { name: "Save as inactive" }).click();
  await expect(form).toContainText("Choose at least one weekday");
  await form.getByLabel("Saturday").check();
  await form.getByLabel("Sunday").check();
  await form.getByText("More options").click();
  await form.getByLabel("Court environment").selectOption("outdoor");
  await form.getByLabel("Priority").fill("10");
  await checkWidth();
  await form.getByRole("button", { name: "Save as inactive" }).click();
  await expect(row(secondRule)).toContainText("Inactive");
  await expect(row(secondRule)).toContainText("Timed discount");
  await expect(row(secondRule)).toContainText("Sunday, Saturday · 09:00–11:00");

  await page.setViewportSize({ width: 1440, height: 900 });
  await button(firstRule, "Edit").click();
  await edit.getByText("More options").click();
  await edit.getByLabel("Priority").fill("20");
  await edit.getByLabel("Amount").fill("60");
  await edit.getByRole("button", { name: "Save adjustment" }).click();
  await expect(rules.getByRole("listitem").first()).toContainText(firstRule);
  await expect(button(firstRule, "Edit")).toBeFocused();
  await button(secondRule, "Edit").click();
  await expect(edit.getByLabel("Amount")).toHaveValue("10");
  await expect(edit.getByLabel("Change")).toHaveValue("reduce");
  await expect(edit.getByLabel("Saturday")).toBeChecked();
  await expect(edit.getByLabel("Start time")).toHaveValue("09:00");
  await edit.getByText("More options").click();
  await expect(edit.getByLabel("Court environment")).toHaveValue("outdoor");
  await edit.getByLabel("Amount").fill("15");
  await edit.getByRole("button", { name: "Save adjustment" }).click();
  await expect(row(secondRule)).toContainText("-15%");
  await expect(row(secondRule)).toContainText("Inactive");
  await button(secondRule, "Activate").click();
  await expect(row(secondRule)).toContainText("Active");
  await button(secondRule, "Deactivate").click();
  await expect(row(secondRule)).toContainText("Inactive");
  await checkWidth();

  await button(secondRule, "Delete rule").click();
  await expect(dialog).toContainText(secondRule);
  await expect(dialog).toContainText(fixture.courtName);
  await expect(dialog).toContainText("-15%");
  await expect(dialog).toContainText("09:00–11:00");
  await expect(dialog).toContainText("permanent");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(button(secondRule, "Delete rule")).toBeFocused();
  await button(secondRule, "Delete rule").click();
  await confirm.click();
  await expect(row(secondRule)).toHaveCount(0);
  await expectConfirmation(page, "Adjustment deleted.");

  const endpoint = `http://127.0.0.1:5501/api/v1/admin/venues/${fixture.venueId}/pricing-rules`;
  const headers = { Authorization: `Bearer ${fixture.manager.token}` };
  const current = (await (await request.get(endpoint, { headers })).json()).data.find(item => item.name === firstRule);
  await button(firstRule, "Delete rule").click();
  const updated = await request.patch(endpoint + "/" + current.id, {
    headers, data: { priority: 25, expected_updated_at: current.updated_at },
  });
  expect(updated.ok()).toBe(true);
  await confirm.click();
  await expect(rules.getByRole("alert")).toContainText("Another administrator");
  await expect(row(firstRule)).toContainText("Priority 25");
  await expect(dialog).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await button(firstRule, "Delete rule").click();
  await checkWidth();
  await confirm.click();
  await expect(row(firstRule)).toHaveCount(0);
  await expect(rules.getByRole("heading", { name: "Price adjustments" })).toBeFocused();

  if (process.env.ADMIN_GUIDE_CAPTURE === "1") {
    await page.setViewportSize({ width: 1440, height: 900 });
    await add.click();
    await form.getByRole("textbox", { name: "Name", exact: true }).fill("Morning discount");
    await form.getByLabel("Change").selectOption("reduce");
    await form.getByLabel("Amount").fill("10");
    await form.getByLabel("Applies to").selectOption({ label: "Court 1" });
    await form.getByLabel("Limit to a time window").check();
    await form.getByLabel("Start time").fill("09:00");
    await form.getByLabel("End time").fill("11:00");
    await capture(page, "rules", form);
    await form.getByRole("button", { name: "Cancel" }).click();
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto("/admin/bookings");
  await page.getByRole("tab", { name: "Walk-in booking" }).click();
  const walkIn = page.getByRole("form", { name: "Record walk-in" });
  await walkIn.getByRole("button", { name: "Refresh slots" }).click();
  await walkIn.getByRole("checkbox", { name: fixture.courtName }).check();
  await walkIn.getByLabel("Start time").selectOption("13:00");
  await walkIn.getByLabel("Player name").fill("Pricing Walk-In");
  await walkIn.getByLabel("Player mobile number").fill(fixture.walkInPhone);
  await walkIn.getByLabel("Promo code").fill(cash);
  await walkIn.getByRole("button", { name: "Review cash total" }).click();
  await expect(walkIn.getByRole("status")).toContainText(/Cash due.*350\.00/);
  await walkIn.getByLabel("Cash received").fill("350");
  await walkIn.getByRole("button", { name: "Record walk-in and cash" }).click();
  await expect(page.getByText("Walk-in and cash payment recorded.")).toBeVisible();

  const staff = await browser.newPage({ baseURL });
  await openPricing(staff, fixture.staff);
  await expect(staff).toHaveURL(/\/admin\/overview$/);
  await expect(staff.getByRole("heading", { name: "Admin Command Center", exact: true })).toBeVisible();
  await expect(staff.getByRole("heading", { name: "Pricing", exact: true })).toHaveCount(0);
  await staff.close();

  const guest = await browser.newPage({ baseURL });
  const grid = `/venues/${fixture.slug}/book?date=${fixture.tomorrow}`;
  const selectSlot = (time) => guest.getByRole("region", { name: new RegExp(fixture.courtName) }).getByRole("button", { name: new RegExp(`^${time}`, "i") }).click();
  const apply = async (code) => {
    await guest.getByLabel("Enter promo code").fill(code);
    const applyButton = guest.getByRole("button", { name: "Apply", exact: true });
    await applyButton.click();
  };
  await guest.goto(grid);
  await selectSlot("11:00 AM");
  await apply("NOT-VALID");
  await expect(guest.getByRole("alert").filter({ hasText: "invalid or unavailable" })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Proceed to Pay" })).toBeDisabled();
  await expect(guest.getByText("To pay", { exact: true })).toHaveCount(0);
  await guest.getByRole("button", { name: "Remove promo code" }).click();
  await expect(guest.getByRole("button", { name: "Proceed to Pay" })).toBeEnabled();
  await apply(online);
  await expect(guest.getByText(/shows estimated savings/)).toBeVisible();
  await guest.getByRole("button", { name: "Proceed to Pay" }).click();
  await guest.getByPlaceholder("98765 43210").fill(fixture.customerPhone);
  await guest.getByRole("button", { name: /Send OTP/ }).click();
  await guest.getByPlaceholder("123456").fill("123456");
  await guest.getByRole("button", { name: "Verify OTP" }).click();
  const checkout = guest.getByRole("dialog", { name: "Booking checkout" });
  const waiver = checkout.getByRole("checkbox");
  await waiver.focus();
  await waiver.press("Space");
  await expect(waiver).toBeChecked();
  await checkout.getByRole("button", { name: "Confirm booking", exact: true }).click();
  await expect(guest).toHaveURL(/\/booking\/[a-f0-9-]+$/);
  await expect(guest.getByText(/Booking Confirmed/i).first()).toBeVisible();
  await expect(guest.getByText("No payment required", { exact: true })).toBeVisible();
  await guest.goto(grid);
  await selectSlot("12:00 PM");
  await apply(online);
  await expect(guest.getByRole("alert").filter({ hasText: "usage limit" })).toBeVisible();
  await expect(guest.getByText(`${online} applied.`, { exact: true })).toHaveCount(0);
  await guest.close();
});
