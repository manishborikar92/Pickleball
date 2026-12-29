import { expect, test } from "@playwright/test";
import { expectConfirmation } from "./confirmation.js";

const base = "http://127.0.0.1:5501/api/v1/__test";
const viewports = [[1440,900], [1920,1080], [1366,768], [1280,720], [1024,768],
  [768,1024], [430,932], [390,844], [360,800], [320,640]];
const titles = {
  overview: "Admin Command Center", bookings: "Bookings", schedule: "Schedule",
  pricing: "Pricing", rewards: "Rewards", courts: "Courts", users: "People", notifications: "Notifications",
  documentation: "Admin documentation",
};
async function adminLogin(page, email, secret) {
  await page.goto("/admin/login");
  await page.getByRole("textbox", { name: "Email" }).fill(email);
  await page.getByPlaceholder("Enter password").fill(secret);
  await page.getByRole("button", { name: /Sign In as Admin/ }).click();
  await expect(page).toHaveURL(/\/admin\/overview$/, { timeout: 10000 });
}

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


async function expectSingleRow(nav) {
  await expect(nav).toHaveCSS("flex-wrap", "nowrap");
  await expect(nav).toHaveCSS("overflow-x", "auto");
  const sameRow = await nav.evaluate(element => {
    const boxes = [...element.children].map(item => item.getBoundingClientRect());
    return Math.max(...boxes.map(box => box.top)) < Math.min(...boxes.map(box => box.bottom));
  });
  expect(sameRow).toBe(true);
}

async function expectTabInView(tablist, tab) {
  await expect.poll(async () => {
    const [item, row] = await Promise.all([tab.boundingBox(), tablist.boundingBox()]);
    return Math.max(row.x - item.x, item.x + item.width - row.x - row.width);
  }).toBeLessThanOrEqual(1);
}

async function inspect(page, area, routes, info) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const [key, title] of Object.entries(routes)) {
    await page.goto(`/${area}/${key}`);
    await expect(page.getByRole("main").getByRole("heading", { name: title }).first()).toBeVisible();
    // The shell must inherit the site's colors, including the original brand accent.
    await expect(page.getByRole("banner").getByRole("button", { name: /refresh/i })).toHaveCount(0);
    expect(await page.locator("#workspace").evaluate(shell => {
      const tokens = ["background", "foreground", "surface", "surface-soft", "surface-panel",
        "surface-high", "accent", "accent-dim", "muted", "border", "danger"];
      const palette = node => tokens.map(key => getComputedStyle(node).getPropertyValue("--" + key).trim());
      return JSON.stringify(palette(shell)) === JSON.stringify(palette(document.documentElement));
    })).toBe(true);
    const navigation = page.getByRole("tablist").or(page.getByRole("navigation", { name: /^(Quick actions|Court operations|Booking groups|Collection pages)$/ }));
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      for (const row of await navigation.all()) await expectSingleRow(row);
      if (width === 1440) {
        const current = page.locator('aside [aria-current="page"]');
        await expect(current).toHaveCSS("border-left-width", "0px");
        await expect(current).toHaveCSS("box-shadow", "none");
        await expect(current).toBeVisible();
      }
      const header = page.getByRole("banner");
      const brand = header.getByRole("link", { name: "Baseline Arena" });
      await expect(header.locator("svg.lucide-chevron-right, svg.lucide-panel-left")).toHaveCount(0);
      if (width >= 1024) {
        await expect(header.getByRole("button")).toHaveCount(0);
        const sidebar = page.locator("aside");
        const logo = await brand.boundingBox();
        const rail = await sidebar.boundingBox();
        expect(logo.x + logo.width).toBe(rail.x + rail.width);
        expect(logo.y).toBe(0);
        expect(logo.height + 1).toBe(rail.y);
        await expect(brand).toHaveCSS("border-right-width", "1px");
        await expect(sidebar).toHaveCSS("border-right-width", "1px");
        await expect(header).toHaveCSS("border-bottom-width", "1px");
        if (area === "admin" && key === "pricing") {
          await expect(sidebar).toHaveCSS("scrollbar-width", "none");
          expect(await sidebar.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
        }
      } else {
        await expect(brand).toHaveCSS("border-right-width", "0px");
        await expect(header.getByRole("button", { name: "Open navigation" })).toBeVisible();
      }
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${key} at ${width}`).toBeLessThanOrEqual(0);
      if ([1440, 768, 390].includes(width)) {
        await page.screenshot({ path: info.outputPath(`${area}-${key}-${width}.png`), fullPage: true, animations: "disabled" });
      }
    }
    const account = page.getByLabel("Account menu");
    await account.click();
    await expect(page.getByRole("banner").getByRole("button", { name: "Sign Out" })).toBeVisible();
    await page.keyboard.press("Escape");
    const opener = page.getByRole("button", { name: "Open navigation" });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Navigation" });
    await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
    await expect(dialog.locator('[aria-current="page"]')).toHaveAttribute("href", `/${area}/${key}`);
    if (area === "admin" && key === "pricing") {
      await expect(dialog).toHaveCSS("scrollbar-width", "none");
      const navigation = dialog.getByRole("navigation", { name: "Sidebar navigation" });
      await expect(navigation.getByRole("link")).toHaveCount(9);
      await navigation.getByRole("link", { name: "Documentation" }).focus();
      await page.keyboard.press("Tab");
      const signOut = dialog.getByRole("button", { name: "Sign Out" });
      await expect(signOut).toBeFocused();
      await expect(signOut).toBeInViewport({ ratio: 1 });
    }
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }
  expect(errors).toEqual([]);
}

test("customer responsive pages and reservation groups", async ({ page, request }, info) => {
  test.setTimeout(120000);
  const response = await request.post(base + "/booking-history");
  expect(response.ok()).toBe(true);
  try {
    await signIn(page, (await response.json()).phone);
    await inspect(page, "dashboard", {
      overview: /Welcome back/, bookings: "My Bookings", wallet: "Wallet & Credits", rewards: "My Rewards", profile: "Profile",
    }, info);
    const name = page.getByLabel("Full name");
    const save = page.getByRole("button", { name: "Save changes" });
    const dismiss = page.getByRole("button", { name: "Dismiss confirmation" });
    await name.fill(" ");
    await save.click();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAttribute("aria-describedby", "profile-name-help profile-name-error");
    await expect(page.getByRole("alert").filter({ hasText: "Enter your full name." })).toBeVisible();
    await expect(dismiss).toHaveCount(0);
    await name.fill("Responsive Player");
    await save.click();
    await expectConfirmation(page, "Your profile has been updated.");
    await expect(name).toHaveValue("Responsive Player");
    await expect(name).toHaveAttribute("aria-invalid", "false");
    await expect(page.getByRole("alert").filter({ hasText: "Enter your full name." })).toHaveCount(0);
    await dismiss.focus();
    await page.keyboard.press("Space");
    await expect(dismiss).toHaveCount(0);
    await name.fill("Responsive Player East");
    await save.click();
    await expectConfirmation(page, "Your profile has been updated.");
    await name.fill(" ");
    await save.click();
    await expect(dismiss).toHaveCount(0);
    await expect(name).toHaveAttribute("aria-invalid", "true");
    expect((await request.post(base + "/booking-history/ledger")).ok()).toBe(true);
    await page.goto("/dashboard/wallet");
    await expect(page.getByText("55 records · Page 1 of 3")).toBeVisible();
    const ledger = page.getByRole("navigation", { name: "Collection pages" });
    await ledger.getByText("Next").click();
    await expect(ledger).toContainText("Page 2 of 3");
    await ledger.getByText("Next").click();
    await expect(page.getByText("Booking credit 1", { exact: true }).filter({ visible: true })).toBeVisible();
    await ledger.getByText("Debits").click();
    await expect(page.getByText("No transactions found")).toBeVisible();
    await page.goto("/dashboard/rewards?status=pending");
    await page.getByRole("button", { name: /Scratch card waiting/ }).click();
    await page.getByRole("button", { name: /Reveal without scratching/i }).click();
    await expect(page.getByText("Test prize").first()).toBeVisible();
    await page.goto("/dashboard/bookings");
    await page.getByRole("button", { name: "Cancelled", exact: true }).click();
    await expect(page).toHaveURL(/group=cancelled/);
    await expect(page.getByText("Showing 1 to 3 of 3 entries")).toBeVisible();
    await page.getByRole("button", { name: "Past", exact: true }).click();
    await expect(page.getByText("Showing 1 to 5 of 26 entries")).toBeVisible();
  } finally {
    await request.delete(base + "/booking-history");
  }
});

test("administrator responsive pages", async ({ page, request }, info) => {
  test.skip(process.env.ADMIN_DESKTOP_AUDIT !== "1", "Requires synthetic administrator");
  test.setTimeout(300000);
  const endpoint = base + "/responsive-admin";
  const account = await (await request.post(endpoint)).json();
  try {
    await adminLogin(page, account.email, account.password);
    await inspect(page, "admin", titles, info);
    for (const [section, tabs] of Object.entries({
      bookings: ["walk-in", "list"], schedule: ["exceptions"], pricing: ["coupons"],
      users: ["accounts"], rewards: ["issued", "configuration"], notifications: ["delivery"],
    })) {
      for (const tab of tabs) {
        await page.goto("/admin/" + section + "?tab=" + tab);
        const tablist = page.getByRole("tablist");
        const panel = page.getByRole("tabpanel");
        await expect(panel).toBeVisible();
        const selectedTab = tablist.getByRole("tab", { selected: true });
        await expect(selectedTab).toHaveAttribute("aria-controls", new RegExp("-panel-" + tab + "$"));
        for (const [width, height] of viewports) {
          await page.setViewportSize({ width, height });
          await expectSingleRow(tablist);
          await expectTabInView(tablist, selectedTab);
          expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), tab + " at " + width).toBeLessThanOrEqual(0);
          if ([1440, 768, 390].includes(width)) {
            await page.screenshot({ path: info.outputPath(tab + "-" + width + ".png"), fullPage: true, animations: "disabled" });
          }
        }
      }
    }

    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto("/admin/rewards?tab=configuration");
    const rewardTabs = page.getByRole("tablist", { name: "Reward sections" });
    const configuration = rewardTabs.getByRole("tab", { name: "Reward configuration" });
    const redeem = rewardTabs.getByRole("tab", { name: "Redeem voucher" });
    await expect(configuration).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => rewardTabs.evaluate(row => row.scrollLeft)).toBeGreaterThan(0);
    await expectTabInView(rewardTabs, configuration);
    const rightOffset = await rewardTabs.evaluate(row => row.scrollLeft);
    await configuration.press("Home");
    await expect(redeem).toBeFocused();
    await expect(redeem).toHaveAttribute("aria-selected", "true");
    await expectTabInView(rewardTabs, redeem);
    expect(await rewardTabs.evaluate(row => row.scrollLeft)).toBeLessThan(rightOffset);
    await redeem.press("End");
    await expect(configuration).toBeFocused();
    await expect(configuration).toHaveAttribute("aria-selected", "true");
    await expectTabInView(rewardTabs, configuration);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    expect((await request.delete(endpoint)).ok()).toBe(true);
  }
});
