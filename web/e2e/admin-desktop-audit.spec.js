import { expect, test } from "@playwright/test";
import { expectConfirmation } from "./confirmation.js";
import { capture } from "./guide-capture.js";

const base = "http://127.0.0.1:5501/api/v1";
const password = "Desktop-Audit-Local-Test!";
const titles = {
  overview: "Admin Command Center", bookings: "Bookings", schedule: "Schedule",
  pricing: "Pricing", rewards: "Rewards", courts: "Courts", users: "People", notifications: "Notifications",
  documentation: "Admin documentation",
};
const routes = {
  super_admin: Object.keys(titles),
  manager: ["overview", "bookings", "schedule", "pricing", "rewards", "users", "notifications", "documentation"],
  staff: ["overview", "bookings", "rewards", "users", "notifications", "documentation"],
};

test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 10000 });
test.skip(process.env.ADMIN_DESKTOP_AUDIT !== "1", "Enable ADMIN_DESKTOP_AUDIT for the isolated desktop role audit");
test.afterAll(async ({ request }) => {
  expect((await request.post(`${base}/__test/admin-audit/cleanup`)).ok()).toBe(true);
});

async function signIn(page, email, secret) {
  await page.goto("/admin/login");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByPlaceholder("Enter password").fill(secret);
  await page.getByRole("button", { name: /Sign In as Admin/ }).click();
  await expect(page).toHaveURL(/\/admin\/overview$/, { timeout: 10000 });
}

async function openPage(page, key) {
  await page.goto(`/admin/${key}`);
  await expect(page.getByRole("heading", { name: titles[key], exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function invite(page, fixture, role, request) {
  await openPage(page, "users");
  await page.getByRole("tab", { name: "Administrator accounts" }).click();
  const invitation = page.locator("details").filter({ hasText: "Invite an administrator" });
  if (!await invitation.locator("form").isVisible()) await invitation.locator("summary").click();
  await invitation.getByRole("textbox", { name: "Full name" }).fill(`Desktop Audit ${role}`);
  await invitation.getByRole("textbox", { name: "Admin email" }).fill(fixture.emails[role]);
  await invitation.getByRole("combobox", { name: "Role" }).selectOption(role);
  await invitation.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(invitation.getByRole("status")).toContainText("Invitation email is queued");
  const response = await request.get(`${base}/__test/admin-audit/activation/${role}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).link;
}

async function verifyRolePages(page, role) {
  for (const key of routes[role]) {
    await openPage(page, key);
    const nav = page.getByRole("navigation", { name: "Sidebar navigation" });
    const actual = await nav.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href").split("/").at(-1)));
    expect(actual.toSorted()).toEqual(routes[role].toSorted());
    if (key === "overview") await expect(page.getByText("Active Courts", { exact: true })).toBeVisible();
    if (key === "bookings") {
      await expect(page.getByRole("tab", { name: "Booking list" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: "Walk-in booking" })).toBeVisible();
    }
  }
  for (const key of Object.keys(titles).filter((value) => !routes[role].includes(value))) {
    await page.goto(`/admin/${key}`);
    await expect(page).toHaveURL(/\/admin\/overview$/);
  }
}

async function verifyDocumentation(page, role) {
  const guide = "/admin/documentation";
  await page.goto(guide);
  const index = page.getByRole("navigation", { name: "Documentation topics" });
  const search = index.getByRole("searchbox");
  const links = index.getByRole("link");
  const count = { staff: 12, manager: 20, super_admin: 25 };
  await expect(index.getByRole("link", { name: "Court blocks" })).toHaveCount(0);
  await expect(links).toHaveCount(count[role]);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(index.getByText("Delivery settings")).toHaveCount(role === "super_admin" ? 1 : 0);
  await expect(index.getByText("Wallet and manual credits")).toHaveCount(role === "staff" ? 0 : 1);
  await search.fill("CASH walk-in");
  await expect(links).toHaveText(["Walk-in booking"]);
  await search.fill("missing topic");
  await expect(index.getByRole("status")).toHaveText("No matching topics");
  expect(page.url()).not.toContain("missing");
  await index.getByRole("button", { name: "Clear" }).click();
  await expect(links).toHaveCount(count[role]);
  await index.getByRole("link", { name: "Walk-in booking" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Walk-in booking", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open panel" })).toHaveAttribute("href", "/admin/bookings?tab=walk-in");
  const image = page.getByRole("button", { name: /Enlarge screenshot of Walk-in form/ });
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.locator("img").evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  await image.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Walk-in form with the cash quote" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(image).toBeFocused();
  const asset = await page.request.get(guide + "/images/delivery");
  expect(asset.status()).toBe(role === "super_admin" ? 200 : 404);
  expect(asset.headers()["cache-control"]).toContain("no-store");
  if (role === "super_admin") expect(asset.headers()["content-type"]).toBe("image/webp");
  expect((await page.request.get(guide + "/images/unknown")).status()).toBe(404);
  expect((await page.request.get(guide + "/images/%2e%2e%2fdelivery")).status()).toBe(404);
  await page.route("**/admin/documentation/images/walk-in", route => route.abort());
  await page.reload();
  await page.getByRole("heading", { name: "Screenshots" }).scrollIntoViewIfNeeded();
  await expect(page.getByText("Screenshot unavailable. Reload the page to try again.")).toBeVisible();
  await page.unroute("**/admin/documentation/images/walk-in");
  await page.reload();
  await expect(image).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Using the admin panel" })).toBeVisible();
  await page.goto(guide + "?topic=delivery");
  if (role === "super_admin") {
    await expect(page.getByRole("heading", { name: "Delivery settings" })).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { name: "Topic unavailable" })).toBeVisible();
    expect(await page.content()).not.toContain("Post-session review requests");
  }
  await page.goto(guide + "?topic=walk-in&topic=delivery");
  await expect(page.getByRole("heading", { name: "Topic unavailable" })).toBeVisible();
  await page.goto(guide + "?topic=unknown");
  await expect(page.getByRole("heading", { name: "Topic unavailable" })).toBeVisible();
  await page.goto(guide + "?topic=blocks");
  await expect(page.getByRole("heading", { name: "Topic unavailable" })).toBeVisible();
  for (const id of ["blocks", "release"]) {
    expect((await page.request.get(guide + "/images/" + id)).status()).toBe(404);
  }
  if (role === "super_admin") {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(guide);
    const browse = index.getByRole("button", { name: "Browse and search topics" });
    await expect(browse).toHaveAttribute("aria-expanded", "false");
    await browse.press("Enter");
    await expect(browse).toHaveAttribute("aria-expanded", "true");
    await search.fill("review requests switches");
    await expect(links).toHaveText(["Delivery settings"]);
    await links.click();
    await expect(page.getByRole("heading", { name: "Delivery settings" })).toBeVisible();
    await expect(browse).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

test("desktop administration checks the permission matrix and live workflows", async ({ page, browser, request }) => {
  test.setTimeout(240000);
  const response = await request.get(`${base}/__test/admin-audit`);
  expect(response.ok()).toBe(true);
  const fixture = await response.json();
  const errors = [];
  const watch = (tab) => {
    tab.on("pageerror", (error) => errors.push(error.message));
    tab.on("console", (message) => {
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource:")) {
        errors.push(message.text());
      }
    });
    tab.on("response", (item) => {
      if (item.url().startsWith("http://127.0.0.1:5500") && item.status() >= 500) {
        errors.push(`HTTP ${item.status()} ${new URL(item.url()).pathname}`);
      }
    });
  };
  watch(page);
  await page.goto("/admin/documentation?topic=walk-in");
  await expect(page).toHaveURL(/\/admin\/login/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/admin/documentation?topic=walk-in");
  const unauthorized = await page.request.get("/admin/documentation/images/delivery", { maxRedirects: 0 });
  expect(unauthorized.status()).toBe(307);
  expect(unauthorized.headers().location).toContain("/admin/login");
  await page.goto("/admin/schedule");
  await expect(page).toHaveURL(/\/admin\/login/);
  const email = page.getByRole("textbox", { name: "Email" });
  await email.fill("invalid-email");
  await page.getByPlaceholder("Enter password").fill("Invalid-Audit-Password!");
  await page.getByRole("button", { name: /Sign In as Admin/ }).click();
  expect(await email.evaluate((input) => input.validity.typeMismatch)).toBe(true);
  await page.getByRole("textbox", { name: "Email" }).fill("audit-invalid@example.com");
  await page.getByPlaceholder("Enter password").fill("Invalid-Audit-Password!");
  await page.getByRole("button", { name: /Sign In as Admin/ }).click();
  await expect(page.getByText("Invalid email or password.", { exact: true })).toBeVisible();

  await signIn(page, fixture.root.email, fixture.root.password);
  await verifyRolePages(page, "super_admin");
  await capture(page, "navigation", page.locator("aside"));
  await verifyDocumentation(page, "super_admin");
  const setup = {};
  for (const role of ["manager", "staff"]) {
    setup[role] = await invite(page, fixture, role, request);
  }
  await openPage(page, "courts");
  await page.getByRole("button", { name: "Court", exact: true }).click();
  await expect(page.getByRole("row").filter({
    has: page.getByRole("cell", { name: "Court 1", exact: true }),
  })).toBeVisible();

  const tabs = {};
  for (const role of ["manager", "staff"]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const tab = await context.newPage();
    tabs[role] = tab;
    watch(tab);
    await tab.goto(setup[role]);
    await tab.getByLabel(/^New password/).fill(password);
    await tab.getByLabel(/^Confirm new password/).fill(password);
    await tab.getByRole("button", { name: "Activate account" }).click();
    await expect(tab.getByRole("status").filter({ hasText: "Your account is active" })).toBeVisible();
    await signIn(tab, fixture.emails[role], password);
    await tab.reload();
    await expect(tab.getByRole("heading", { name: "Admin Command Center" })).toBeVisible();
    await verifyRolePages(tab, role);
    await verifyDocumentation(tab, role);
    await capture(tab, "navigation-" + role, tab.locator("aside"));
    await openPage(tab, "users");
    await expect(tab.getByText("Invite an administrator", { exact: true })).toHaveCount(0);
    await openPage(tab, "rewards");
    await expect(tab.getByRole("heading", { name: "Redemption Desk" })).toBeVisible();
    await expect(tab.getByRole("tab", { name: "Reward configuration" })).toHaveCount(role === "manager" ? 1 : 0);
  }

  const manager = tabs.manager;
  await openPage(manager, "schedule");
  await manager.getByRole("tab", { name: "Date exceptions" }).click();
  await manager.getByRole("button", { name: "Add exception" }).click();
  await manager.getByRole("form", { name: "Add daily exception" }).getByLabel("Date").fill(fixture.tomorrow);
  await manager.getByRole("form", { name: "Add daily exception" }).getByLabel("Applies to").selectOption({ label: "Court 2" });
  await manager.getByLabel("What changes?").selectOption("blocked");
  await manager.getByLabel("Start time").fill("06:15");
  await manager.getByLabel("End time").fill("07:25");
  await manager.getByText("Internal note (optional)", { exact: true }).click();
  await manager.getByRole("textbox", { name: "Internal note", exact: true }).fill("Desktop audit exception");
  await manager.getByRole("button", { name: "Save exception" }).click();
  const entry = manager.getByRole("listitem").filter({ hasText: "Desktop audit exception" });
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "Delete exception" }).click();
  await manager.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(entry).toHaveCount(0);
  expect((await request.post(`${base}/__test/admin-audit/exception-pages`)).ok()).toBe(true);
  await manager.reload();
  const schedulePages = manager.getByRole("navigation", { name: "Results pages" });
  await expect(schedulePages).toContainText("Page 1 of 2");
  await schedulePages.getByRole("link", { name: "Next" }).click();
  await expect(schedulePages).toContainText("Page 2 of 2");
  await schedulePages.getByRole("link", { name: "Previous" }).click();
  await expect(schedulePages).toContainText("Page 1 of 2");
  await manager.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
  await manager.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
  await manager.getByRole("button", { name: "Filter exceptions" }).click();
  await expect(manager.getByText("No exceptions match these dates.")).toBeVisible();
  await manager.getByRole("link", { name: "All dates", exact: true }).click();
  await expect(manager.getByText("Desktop date filter test 1", { exact: true })).toBeVisible();

  await openPage(manager, "rewards");
  await manager.getByRole("tab", { name: "Reward configuration" }).click();
  await manager.getByRole("button", { name: "New scratch card" }).click();
  await manager.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(manager.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  await manager.getByRole("button", { name: "New scratch card" }).click();
  await manager.getByRole("textbox", { name: "Name" }).fill("Desktop audit scratch card");
  await manager.getByRole("textbox", { name: "Label" }).fill("Desktop audit prize");
  const probability = manager.getByRole("spinbutton", { name: /Probability/ });
  await probability.fill("0.5");
  await manager.getByRole("button", { name: "Create scratch card" }).click();
  await expect(manager.getByRole("alert").filter({ hasText: /probabilit/i })).toBeVisible();
  await capture(manager, "configuration");
  await probability.fill("1");
  await manager.getByRole("button", { name: "Create scratch card" }).click();
  await expectConfirmation(manager, "Reward mechanism created.");
  const mechanism = manager.getByText("Desktop audit scratch card", { exact: true }).locator("xpath=../../..");
  await expect(mechanism.getByRole("button", { name: "Activate" })).toBeVisible();
  await mechanism.getByRole("button", { name: "Activate" }).click();
  await expect(mechanism.getByRole("button", { name: "Pause" })).toBeVisible();
  await expectConfirmation(manager, "Reward mechanism activated.");
  await mechanism.getByRole("button", { name: "Pause" }).click();
  await expectConfirmation(manager, "Reward mechanism paused.");
  await expect(mechanism.getByRole("button", { name: "Activate" })).toBeVisible();
  await mechanism.getByRole("button", { name: "Edit scratch card" }).click();
  await manager.getByRole("button", { name: "Cancel", exact: true }).click();
  await mechanism.getByRole("button", { name: "Edit scratch card" }).click();
  await manager.getByRole("textbox", { name: "Name" }).fill("Desktop audit scratch card revised");
  const addPrize = manager.getByRole("button", { name: "Add prize" });
  await addPrize.click();
  await addPrize.click();
  await manager.getByRole("button", { name: "Remove prize p2", exact: true }).click();
  await addPrize.click();
  const prizeIds = await manager.getByRole("textbox", { name: "Id", exact: true }).evaluateAll((inputs) => inputs.map((input) => input.value));
  expect(new Set(prizeIds).size).toBe(3);
  for (const id of prizeIds.slice(1)) await manager.getByRole("button", { name: `Remove prize ${id}`, exact: true }).click();
  await manager.getByRole("button", { name: "Save Changes" }).click();
  await expectConfirmation(manager, "Reward mechanism saved.");
  await expect(manager.getByText("Desktop audit scratch card revised", { exact: true })).toBeVisible();
  await manager.reload();
  await expect(manager.getByText("Desktop audit scratch card revised", { exact: true })).toBeVisible();

  const staff = tabs.staff;
  await openPage(staff, "bookings");
  const actionsTab = staff.getByRole("tab", { name: "Walk-in booking" });
  await actionsTab.click();
  const walkIn = staff.getByRole("form", { name: "Record walk-in" });
  await expect(walkIn.getByRole("checkbox", { name: "Court 1", exact: true })).toBeVisible();
  await walkIn.getByRole("checkbox", { name: "Court 1", exact: true }).check();
  const start = walkIn.getByRole("combobox", { name: "Start time" });
  const firstStart = await start.locator("option[value]:not([value='']):not([disabled])").first().getAttribute("value");
  await start.selectOption(firstStart);
  await staff.getByLabel(/Player name/).fill("Desktop Audit Player");
  await staff.getByLabel(/Player mobile number/).fill(fixture.phone);
  await staff.getByRole("button", { name: "Review cash total" }).click();
  await expect(staff.getByRole("status").filter({ hasText: "Cash due" })).toBeVisible();
  await capture(staff, "walk-in", walkIn, [staff.getByLabel(/Player mobile number/)]);
  await staff.getByLabel(/Cash received/).fill("1");
  await staff.getByRole("button", { name: "Record walk-in and cash" }).click();
  await expect(staff.getByLabel(/Cash received/)).toHaveAttribute("aria-invalid", "true");
  await expect(staff.getByText("Cash received must match the amount due.", { exact: true })).toBeVisible();
  await capture(staff, "cash-error", walkIn, [staff.getByLabel(/Player mobile number/)]);
  await staff.getByLabel(/Cash received/).fill("500");
  await staff.getByRole("button", { name: "Record walk-in and cash" }).click();
  await expect(staff.getByRole("status").filter({ hasText: "Walk-in and cash payment recorded." })).toBeVisible();
  await staff.goto("/admin/overview");
  await expect(staff.getByText("Revenue Today")).toBeVisible();
  await capture(staff, "overview");
  await openPage(staff, "bookings");
  await expect(staff.getByText("Desktop Audit Player", { exact: true }).filter({ visible: true })).toBeVisible();
  await capture(staff, "bookings");
  if (process.env.ADMIN_GUIDE_CAPTURE === "1") {
    for (const [role, operator] of [["staff", staff], ["manager", manager]]) {
      await openPage(operator, "users");
      const phone = operator.getByLabel("Customer phone");
      await phone.fill(fixture.phone);
      await operator.getByRole("button", { name: "Search", exact: true }).click();
      await expect(operator.getByRole("heading", { name: "Desktop Audit Player", exact: true })).toBeVisible();
      await expect(operator.getByRole("tab", { name: "Wallet" })).toHaveCount(role === "manager" ? 1 : 0);
      await expect(operator.getByText("Change customer phone", { exact: true })).toHaveCount(0);
      await expect(operator.getByRole("table")).toBeVisible();
      await capture(operator, "customers-" + role, operator.locator("#workspace"), [phone, operator.getByText(/\+91/)]);
    }
    await openPage(staff, "bookings");
  }

  for (const operator of [page, manager, staff]) {
    await operator.goto("/admin/bookings?tab=blocks");
    await expect(operator.getByRole("tab", { name: "Booking list" })).toHaveAttribute("aria-selected", "true");
    await expect(operator.getByRole("tab", { name: "Court blocks" })).toHaveCount(0);
  }
  expect((await request.post(`${base}/__test/admin-audit/booking-pages`)).ok()).toBe(true);
  await staff.goto("/admin/bookings?group=all");
  const pages = staff.getByRole("navigation", { name: "Results pages" });
  await expect(pages).toContainText("Page 1 of 2");
  await pages.getByRole("link", { name: "Next" }).click();
  await expect(pages).toContainText("Page 2 of 2");
  await pages.getByRole("link", { name: "Previous" }).click();
  await expect(pages).toContainText("Page 1 of 2");
  await staff.getByLabel("From", { exact: true }).fill(fixture.tomorrow);
  await staff.getByLabel("Through", { exact: true }).fill(fixture.tomorrow);
  await staff.getByRole("combobox", { name: "Court", exact: true }).selectOption({ label: "Court 2" });
  await staff.getByRole("button", { name: "Filter bookings" }).click();
  await expect(staff.getByText("No matching bookings", { exact: true })).toBeVisible();
  await staff.getByRole("combobox", { name: "Court", exact: true }).selectOption({ label: "Court 1" });
  await staff.getByRole("button", { name: "Filter bookings" }).click();
  await expect(staff.getByRole("row").filter({ has: staff.getByText("Desktop test page row 1", { exact: true }) })).toBeVisible();

  const voucher = await request.post(`${base}/__test/admin-audit/voucher`);
  expect(voucher.ok()).toBe(true);
  const { code } = await voucher.json();
  await openPage(staff, "rewards");
  await staff.getByRole("tab", { name: "Issued rewards" }).click();
  await staff.getByRole("textbox", { name: /Search by player or prize/ }).fill("Desktop Audit Player");
  await staff.getByRole("combobox", { name: "Status" }).selectOption("pending");
  const reward = staff.getByRole("row").filter({ hasText: "Desktop Audit Player" });
  await expect(reward).toBeVisible();
  await capture(staff, "issued", staff.locator("main"), [staff.getByText(/\+91/)]);
  await reward.getByRole("button", { name: /Expire/ }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(reward).toHaveCount(0);
  await staff.getByRole("tab", { name: "Redeem voucher" }).click();
  await staff.getByPlaceholder("RWD-XXXXXXXX").fill(code);
  await staff.getByRole("button", { name: "Look up" }).click();
  await expect(staff.getByText("Desktop Counter Voucher", { exact: true })).toBeVisible();
  await capture(staff, "redeem", staff.locator("main"), [
    staff.getByPlaceholder("RWD-XXXXXXXX"), staff.getByText(code, { exact: true }), staff.getByText(/\+91/),
  ]);
  await staff.getByRole("button", { name: "Mark Redeemed", exact: true }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(staff.getByRole("status").filter({ hasText: "Redeemed — enjoy!" })).toBeVisible();
  await capture(staff, "redeemed", staff.locator("main"), [
    staff.getByPlaceholder("RWD-XXXXXXXX"), staff.getByText(code, { exact: true }), staff.getByText(/\+91/),
  ]);
  expect((await request.post(`${base}/__test/admin-audit/reward-pages`)).ok()).toBe(true);
  await staff.goto("/admin/rewards?tab=issued");
  await staff.getByRole("combobox", { name: "Status" }).selectOption("pending");
  await expect(staff).toHaveURL(/status=pending/);
  await staff.getByRole("textbox", { name: /Search by player or prize/ }).fill("Desktop Audit Player");
  expect(new URL(staff.url()).searchParams.has("search")).toBe(false);
  const expires = staff.getByRole("button", { name: "Card expiry", exact: true });
  const firstResult = staff.getByRole("row").filter({ hasText: "Desktop Audit Player" }).first();
  const before = await firstResult.innerText();
  await expires.click();
  await expect(firstResult).not.toHaveText(before);
  await expect(staff.getByText("Page 1 of 2", { exact: true })).toBeVisible();
  await staff.getByRole("button", { name: "Next Page" }).click();
  await expect(staff.getByText("Page 2 of 2", { exact: true })).toBeVisible();
  await staff.getByRole("button", { name: "Previous Page" }).click();
  await expect(staff.getByText("Page 1 of 2", { exact: true })).toBeVisible();

  for (const tab of [page, manager, staff]) {
    await tab.getByRole("button", { name: "Sign Out" }).click();
    await expect(tab).toHaveURL(/\/admin\/login/);
    await tab.goto("/admin/bookings");
    await expect(tab).toHaveURL(/\/admin\/login/);
  }
  expect(errors).toEqual([]);
});

test("notification toggles reflect the saved value and survive reload", async ({ page, request }) => {
  const response = await request.get(`${base}/__test/admin-audit`);
  expect(response.ok()).toBe(true);
  const { root } = await response.json();
  await signIn(page, root.email, root.password);
  await openPage(page, "notifications");
  await expect(page.getByRole("heading", { name: "Recent Notification Activity" })).toBeVisible();
  const activity = page.getByRole("tabpanel").filter({ has: page.getByRole("heading", { name: "Recent Notification Activity" }) });
  const baselineSent = Number((await activity.getByText(/^sent: \d+$/).allTextContents())[0]?.split(": ")[1] || 0);
  let emptyStatus;
  for (const status of ["failed", "cancelled", "skipped", "sending", "scheduled"]) {
    if (!(await activity.getByText(new RegExp("^" + status + ": \\d+$")).count())) { emptyStatus = status; break; }
  }
  expect((await request.post(`${base}/__test/admin-audit/activity`)).ok()).toBe(true);
  await page.reload();
  await expect(activity.getByRole("listitem").getByText("Review request", { exact: true }).first()).toBeVisible();
  await expect(activity.getByText("sent: " + (baselineSent + 1), { exact: true })).toBeVisible();
  await expect(activity.getByText("Simulated", { exact: true }).first()).toBeVisible();
  if (emptyStatus) {
    await activity.getByLabel("Status").selectOption(emptyStatus);
    await activity.getByRole("button", { name: "Filter activity" }).click();
    await expect(activity.getByText("No notifications match these filters.")).toBeVisible({ timeout: 15000 });
    await expect(activity.getByText("sent: " + (baselineSent + 1), { exact: true })).toBeVisible();
  }
  await activity.getByLabel("Status").selectOption("sent");
  await activity.getByLabel("Type").selectOption("review_request");
  await activity.getByRole("button", { name: "Filter activity" }).click();
  await expect(page).toHaveURL(/type=review_request/);
  await expect(activity.getByRole("listitem").getByText("Review request", { exact: true }).first()).toBeVisible();
  await capture(page, "activity", activity.last());
  await page.getByRole("tab", { name: "Delivery settings" }).click();
  await expect(page.getByRole("heading", { name: "WhatsApp Notifications" })).toBeVisible();
  await capture(page, "delivery");
  for (const label of [/Booking reminders/, /Post-session review requests/]) {
    const toggle = page.getByRole("switch", { name: label });
    const initial = await toggle.getAttribute("aria-checked");
    const changed = initial === "true" ? "false" : "true";
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", changed);
    await expectConfirmation(page, `${label.source} ${changed === "true" ? "enabled" : "disabled"}.`);
    await page.reload();
    await expect(toggle).toHaveAttribute("aria-checked", changed);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", initial);
  }
  const reminders = page.getByRole("switch", { name: /Booking reminders/ });
  const saved = await reminders.getAttribute("aria-checked");
  await page.route("**/admin/notifications*", (route) => (
    route.request().method() === "POST" ? route.abort() : route.continue()
  ));
  await reminders.click();
  await expect(page.getByRole("alert").filter({ hasText: /couldn't save the notification settings/i })).toBeVisible();
  await expect(reminders).toHaveAttribute("aria-checked", saved);
  await expect(reminders).toBeEnabled();
  await expect(page.getByRole("button", { name: "Dismiss confirmation" })).toHaveCount(0);
  await capture(page, "delivery-error");
});
