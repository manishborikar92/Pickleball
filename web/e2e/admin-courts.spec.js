import { expect, test } from "@playwright/test";
import { expectConfirmation } from "./confirmation.js";
import { capture } from "./guide-capture.js";

const api = "http://127.0.0.1:5501/api/v1";

test("court details, closure conflicts, stale edits and daily exception filters", async ({ page, request, browser }) => {
  test.setTimeout(120000);
  const setup = await request.get(`${api}/__test/courts`);
  expect(setup.ok()).toBeTruthy();
  const fixture = await setup.json();
  const base = `${api}/admin/venues/${fixture.venueId}`;
  const directHeaders = { Authorization: `Bearer ${fixture.admin.token}` };
  const signIn = async (tab, person, next) => {
    await request.post(`${api}/__test/reset-login-limit`);
    await tab.goto(`/admin/login?next=${next}`);
    await tab.getByLabel(/^Email/).fill(person.email);
    await tab.getByLabel(/^Password/).fill(person.password);
    await tab.getByRole("button", { name: "Sign In as Admin" }).click();
  };
  const getCourt = async (courtId = fixture.first.id) => {
    const response = await request.get(`${base}/courts`, { headers: directHeaders });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data.find(({ id }) => id === courtId);
  };
  const publicCourts = async () => {
    const response = await request.get(`${api}/venues/${fixture.venueId}/availability?date=${fixture.tomorrow}`);
    expect(response.ok()).toBeTruthy();
    return (await response.json()).data.courts;
  };
  const editor = page.getByRole("form", { name: "Edit court details" });

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, fixture.admin, "/admin/courts");
    await expect(page).toHaveURL(/\/admin\/courts$/);
    const firstEdit = page.getByRole("button", { name: `Edit ${fixture.first.name}`, exact: true });
    await expect(page.locator("dl dt")).toHaveText(["Active courts", "Offline courts"]);
    await firstEdit.click();
    await expect(editor.getByLabel("Operational status").locator("option")).toHaveText(["Active", "Offline"]);
    await expect(editor.getByLabel(/reason/i)).toHaveCount(0);
    await expect(firstEdit).toHaveAttribute("aria-expanded", "true");
    await page.evaluate(() => {
      const region = document.querySelector('[role="status"][aria-atomic="true"]');
      window.confirmations = [];
      new MutationObserver(() => {
        if (region.textContent) window.confirmations.push(region.textContent);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    });
    await expect(firstEdit.locator("xpath=..").getByRole("form", { name: "Edit court details" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Edit court" })).toBeFocused();
    await editor.getByLabel("Court name").fill("  ");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(editor.getByText(/too small|at least|characters/i)).toBeVisible();
    await expect(editor.getByLabel("Court name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("button", { name: "Dismiss confirmation" })).toHaveCount(0);
    const renamed = `${fixture.first.name} revised`;
    const surface = "H".repeat(50);
    await editor.getByLabel("Court name").fill(renamed);
    await editor.getByLabel("Surface type").fill(surface);
    await editor.getByLabel("Operational status").selectOption("offline");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(firstEdit.locator("xpath=ancestor::tr/following-sibling::tr[1]").getByRole("form", { name: "Edit court details" })).toBeVisible();
    await expect(editor.getByLabel("Surface type")).toHaveValue(surface);
    await expect(editor.getByLabel("Operational status")).toHaveValue("offline");
    if (process.env.ADMIN_GUIDE_CAPTURE === "1") {
      await editor.getByLabel("Court name").fill("Court 3");
      await editor.getByLabel("Surface type").fill("Pro Cushion");
      await capture(page, "courts", editor);
      await editor.getByLabel("Court name").fill(renamed);
      await editor.getByLabel("Surface type").fill(surface);
    }
    await expect(editor.getByRole("alert")).toHaveCount(0);
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("button", { name: "Court", exact: true }).click();
    await expect(editor.getByLabel("Surface type")).toHaveValue(surface);
    await page.screenshot({ path: test.info().outputPath("inline-court-desktop.png"), animations: "disabled" });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(editor.getByLabel("Court name")).toHaveValue(renamed);
    await editor.evaluate(form => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await expectConfirmation(page, "Court details saved.");
    await expect(page.getByRole("button", { name: `Edit ${renamed}`, exact: true })).toBeFocused();
    await expect(editor).toHaveCount(0);
    expect(await page.evaluate(() => window.confirmations)).toEqual(["Court details saved."]);
    const cdp = await page.context().newCDPSession(page);
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const statuses = nodes.filter(node => node.role?.value === "status" &&
      node.properties?.some(property => property.name === "live" && property.value.value === "polite"));
    expect(statuses).toHaveLength(1);
    expect(statuses[0].properties).toContainEqual(expect.objectContaining({
      name: "atomic", value: expect.objectContaining({ value: true }),
    }));
    expect(nodes.filter(node => node.role?.value === "StaticText" && node.name?.value === "Court details saved.")).toHaveLength(1);
    await cdp.detach();
    const dismiss = page.getByRole("button", { name: "Dismiss confirmation" });
    await dismiss.focus();
    await page.keyboard.press("Escape");
    await expect(dismiss).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Edit ${renamed}`, exact: true })).toBeFocused();
    expect((await getCourt()).surface_type).toBe(surface);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    expect((await publicCourts()).some(({ court_id }) => court_id === fixture.first.id)).toBe(false);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/courts?status=active");
    await expect(page.getByRole("link", { name: "Show all courts" })).toBeVisible();
    await expect(page.getByRole("button", { name: `Edit ${renamed}`, exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Show all courts" }).click();
    await page.getByRole("button", { name: `Edit ${renamed}`, exact: true }).click();
    await expect(editor.getByLabel("Operational status")).toHaveValue("offline");
    await page.setViewportSize({ width: 390, height: 844 });
    await editor.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: `Edit ${renamed}`, exact: true })).toBeFocused();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: `Edit ${renamed}`, exact: true }).click();
    const prior = await getCourt();
    const direct = await request.patch(`${base}/courts/${fixture.first.id}`, {
      headers: directHeaders, data: { surface_type: "Synthetic", expected_updated_at: prior.updated_at },
    });
    expect(direct.ok()).toBeTruthy();
    await editor.getByLabel("Operational status").selectOption("active");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "updated by another operator" })).toBeVisible();
    await capture(page, "courts-stale", page.getByRole("alert").filter({ hasText: "updated by another operator" }).locator(".."));
    await page.getByRole("button", { name: "Reload court details" }).click();
    await expect(editor.getByLabel("Surface type")).toHaveValue("Synthetic");
    await editor.getByLabel("Operational status").selectOption("active");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expectConfirmation(page, "Court details saved.");
    await dismiss.focus();
    await page.keyboard.press("Enter");
    await expect(dismiss).toHaveCount(0);
    expect((await publicCourts()).find(({ court_id }) => court_id === fixture.first.id).court_name).toBe(renamed);

    // Two distinct saves with the same text must each announce once. The
    // second timer must stay paused during interaction and resume afterward.
    const editRenamed = page.getByRole("button", { name: `Edit ${renamed}`, exact: true });
    for (const value of ["Indoor test", "Synthetic"]) {
      await editRenamed.click();
      await editor.getByLabel("Surface type").fill(value);
      await editor.getByRole("button", { name: "Save changes" }).click();
      await expect(editor).toHaveCount(0);
      await expectConfirmation(page, "Court details saved.");
    }
    // A custom modal hides the visual toast without removing the live region.
    await page.evaluate(() => {
      const modal = document.createElement("div");
      modal.id = "toast-test-dialog";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      document.body.append(modal);
    });
    await expect(dismiss).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Court details saved." })).toHaveCount(1);
    await page.locator("#toast-test-dialog").evaluate(modal => modal.remove());
    await page.waitForTimeout(3000);
    await dismiss.hover();
    await page.waitForTimeout(6200);
    await expect(dismiss).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(dismiss).toHaveCount(0, { timeout: 4500 });
    await expect(editRenamed).toBeFocused();

    const customerContext = await browser.newContext();
    try {
      const customerPage = await customerContext.newPage();
      await customerPage.goto(`/venues/besa-nagpur/book?date=${fixture.tomorrow}`);
      const firstCourt = customerPage.getByRole("region", { name: new RegExp(renamed) });
      const secondCourt = customerPage.getByRole("region", { name: new RegExp(fixture.second.name) });
      await expect(firstCourt.getByText(/Synthetic/)).toBeVisible();
      await firstCourt.getByRole("button", { name: /^2:00 PM to 3:00 PM$/ }).click();
      await expect(customerPage.getByRole("button", { name: "Proceed to Pay" })).toBeEnabled();
      const live = await getCourt();
      expect((await request.patch(`${base}/courts/${fixture.first.id}`, { headers: directHeaders,
        data: { status: "offline", expected_updated_at: live.updated_at } })).ok()).toBeTruthy();
      await secondCourt.getByRole("button", { name: /^2:00 PM to 3:00 PM$/ }).click();
      await expect(customerPage.getByRole("alert").filter({ hasText: "A selected court or time range is no longer available." })).toBeVisible();
      await expect(firstCourt).toHaveCount(0);
      await expect(secondCourt.getByRole("button", { name: /^2:00 PM to 3:00 PM$/ })).toHaveAttribute("aria-pressed", "false");
      await expect(customerPage.getByRole("button", { name: "Proceed to Pay" })).toBeDisabled();
      const closed = await getCourt();
      expect((await request.patch(`${base}/courts/${fixture.first.id}`, { headers: directHeaders,
        data: { status: "active", expected_updated_at: closed.updated_at } })).ok()).toBeTruthy();
    } finally { await customerContext.close(); }

    await page.goto("/admin/bookings");
    await page.getByRole("tab", { name: "Walk-in booking" }).click();
    const walkIn = page.getByRole("form", { name: "Record walk-in" });
    await walkIn.getByRole("button", { name: "Refresh slots" }).click();
    await walkIn.getByRole("checkbox", { name: fixture.second.name }).check();
    await walkIn.getByLabel("Start time").selectOption("15:00");
    await walkIn.getByLabel("Player name").fill("Court review customer");
    await walkIn.getByLabel("Player mobile number").fill(fixture.playerPhone);
    const second = await getCourt(fixture.second.id);
    expect((await request.patch(`${base}/courts/${second.id}`, { headers: directHeaders,
      data: { status: "offline", expected_updated_at: second.updated_at } })).ok()).toBeTruthy();
    expect((await request.post(`${api}/__test/courts/fail-availability`)).ok()).toBeTruthy();
    await walkIn.getByRole("button", { name: "Review cash total" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "The request could not be completed" })).toBeVisible();
    await expect(walkIn.getByRole("button", { name: "Review cash total" })).toBeDisabled();
    await expect(walkIn.getByLabel("Start time")).toHaveCount(0);
    await expect(walkIn.getByLabel("Player name")).toHaveValue("Court review customer");
    await walkIn.getByRole("button", { name: "Refresh slots" }).click();
    await expect(walkIn.getByRole("checkbox", { name: renamed })).toBeVisible();
    await expect(walkIn.getByRole("checkbox", { name: fixture.second.name })).toHaveCount(0);
    const secondClosed = await getCourt(fixture.second.id);
    expect((await request.patch(`${base}/courts/${second.id}`, { headers: directHeaders,
      data: { status: "active", expected_updated_at: secondClosed.updated_at } })).ok()).toBeTruthy();
    await page.goto("/admin/courts");

    const hold = await request.post(`${api}/bookings/hold`, { headers: { Authorization: `Bearer ${fixture.customerToken}` }, data: {
      venue_id: fixture.venueId, court_ids: [fixture.first.id], slot_date: fixture.tomorrow, slot_start_times: ["14:00"],
    } });
    expect(hold.status()).toBe(201);
    await page.getByRole("button", { name: `Edit ${renamed}`, exact: true }).click();
    await editor.getByLabel("Operational status").selectOption("offline");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "existing booking or active hold" })).toBeVisible();
    await expect(page.getByText(`Conflicting reservation on ${fixture.tomorrow} · 14:00–15:00.`)).toBeVisible();
    await capture(page, "court-conflict", page.getByRole("alert").filter({ hasText: "existing booking or active hold" }).locator(".."));
    await expect(editor.getByLabel("Operational status")).toHaveValue("offline");
    expect((await getCourt()).status).toBe("active");
    await editor.getByRole("button", { name: "Cancel" }).click();

    await page.goto("/admin/schedule?tab=exceptions&limit=1");
    const filters = page.getByRole("form", { name: "Daily exception filters" });
    const courtFilter = filters.getByRole("combobox", { name: "Court" });
    await courtFilter.selectOption(fixture.first.id);
    await filters.getByRole("button", { name: "Filter exceptions" }).click();
    await expect(page).toHaveURL(new RegExp(`court_id=${fixture.first.id}`));
    await expect(page.getByText("Managed court first exception", { exact: true })).toBeVisible({ timeout: 15000 });
    const pagination = page.getByRole("navigation", { name: "Results pages" });
    await expect(pagination).toContainText("Page 1 of 2");
    await pagination.getByRole("link", { name: "Next" }).click();
    await expect(pagination).toContainText("Page 2 of 2");
    await expect(courtFilter.locator("option:checked")).toHaveText(renamed);
    await expect(page.getByText("Managed court second exception", { exact: true })).toBeVisible();
    await page.reload();
    await expect(courtFilter).toHaveValue(fixture.first.id);
    await filters.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
    await filters.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
    await filters.getByRole("button", { name: "Filter exceptions" }).click();
    await expect(page.getByText("Managed court second exception", { exact: true })).toBeVisible();
    await expect(page.getByText("Other court exception", { exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "All dates" }).click();
    await expect(filters.getByRole("link", { name: "All dates" })).toHaveCount(0);
    await expect(courtFilter).toHaveValue(fixture.first.id);
    await expect(filters.getByLabel("From", { exact: true })).toHaveValue("");
    await expect(filters.getByLabel("Through", { exact: true })).toHaveValue("");
    await expect(pagination).toContainText("Page 1 of 2");
    await page.goBack();
    await expect(courtFilter).toHaveValue(fixture.first.id);
    await expect(filters.getByLabel("From", { exact: true })).toHaveValue(fixture.tomorrow);
    await expect(filters.getByLabel("Through", { exact: true })).toHaveValue(fixture.tomorrow);

    await page.goto(`/admin/schedule?tab=exceptions&from=0000-01-01&court_id=${fixture.first.id}`);
    await expect(page.getByRole("alert").filter({ hasText: "Enter a valid start date" })).toBeVisible();
    await expect(courtFilter).toHaveValue(fixture.first.id);
    await filters.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
    await filters.getByRole("button", { name: "Filter exceptions" }).click();
    await expect(page.getByText("Managed court second exception", { exact: true })).toBeVisible();

    expect((await request.post(`${api}/__test/courts/inventory`)).ok()).toBeTruthy();
    await page.goto("/admin/courts");
    await page.getByRole("button", { name: "Next Page" }).click();
    await expect(page.getByText("Page 2 of 2", { exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Rows per page" }).selectOption("50");
    await expect(page.getByText("Page 1 of 1", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit Browser pagination court 21" })).toBeVisible();

    const managerContext = await browser.newContext();
    try {
      const manager = await managerContext.newPage();
      await signIn(manager, fixture.manager, "/admin/courts");
      await expect(manager).toHaveURL(/\/admin\/overview$/);
      await expect(manager.getByRole("heading", { name: "Courts", exact: true })).toHaveCount(0);
    } finally { await managerContext.close(); }
  } finally {
    expect((await request.post(`${api}/__test/courts/cleanup`)).ok()).toBeTruthy();
  }
});
