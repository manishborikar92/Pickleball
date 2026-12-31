import { expect, test } from "@playwright/test";
import { COOKIE_NAMES } from "../src/config/auth.config.js";

const fixtureApi = "http://127.0.0.1:5501/api/v1/__test/customer-auth";
test.use({ actionTimeout: 10000, trace: "retain-on-failure" });

async function createFixture(request) {
  const response = await request.get(fixtureApi);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function otpCount(request, fixture, index) {
  const response = await request.get(`${fixtureApi}/${fixture.id}/otp-count/${index}`);
  return (await response.json()).count;
}

async function finishCooldown(page, request, fixture, index) {
  expect((await request.post(`${fixtureApi}/${fixture.id}/age/${index}`)).ok()).toBe(true);
  await page.clock.fastForward(61000);
  await expect(page.getByRole("button", { name: "Resend Code", exact: true })).toBeEnabled();
}

async function expectOtpStep(page, phone) {
  await expect(page.getByText(`Sent to +91 XXXXX ${phone.slice(-5)}`, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Resend Code in/ })).toBeDisabled();
  await expect(page.getByLabel("Verification code")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Back(?: to phone entry)?$/i })).toHaveCount(0);
  await expect(page.getByText("Back", { exact: true })).toHaveCount(0);
  await expectNoProgressLabels(page);
}

async function expectNoProgressLabels(page) {
  for (const label of ["Step 1 of 2", "Step 2 of 2", "Step 2 of 2 — Almost done!"]) {
    await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  }
}

test("dedicated login resends, recovers, onboards and renews the browser session", async ({ page, request }) => {
  const fixture = await createFixture(request);
  try {
    const target = "/dashboard/bookings?limit=10&status=completed";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await page.goto(target);
    await expect(page).toHaveURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(target);
    await expect(page.getByLabel("Phone number")).toBeVisible();
    await expectNoProgressLabels(page);
    await expect(page.getByRole("button", { name: /Continue to code/ })).toHaveCount(0);
    await page.getByLabel("Phone number").fill(fixture.phones[0]);
    await page.getByRole("button", { name: /Send OTP/ }).click();
    await expectOtpStep(page, fixture.phones[0]);
    await expect(page.getByLabel("Phone number")).toHaveCount(0);
    expect(await otpCount(request, fixture, 0)).toBe(1);

    // Advance browser time alone. The backend must still enforce its own clock.
    await page.clock.fastForward(31000);
    await page.getByRole("button", { name: "Resend Code", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Please wait" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Resend Code in/ })).toBeDisabled();
    expect(await otpCount(request, fixture, 0)).toBe(1);

    await finishCooldown(page, request, fixture, 0);
    const login = /\/login(?:\?|$)/;
    const abortAction = async (route) => {
      if (route.request().method() === "POST") await route.abort();
      else await route.continue();
    };
    await page.route(login, abortAction);
    await page.getByRole("button", { name: "Resend Code", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Unable to send" })).toBeVisible();
    await page.unroute(login, abortAction);
    expect(await otpCount(request, fixture, 0)).toBe(1);

    await page.getByLabel("Verification code").fill("111111");
    const resend = page.getByRole("button", { name: "Resend Code", exact: true });
    await resend.evaluate((button) => { button.click(); button.click(); });
    await expect(page.getByRole("status").filter({ hasText: "Verification code resent." })).toBeVisible();
    await expect(page.getByLabel("Verification code")).toHaveValue("");
    await expect(page.getByRole("button", { name: /Resend Code in/ })).toBeDisabled();
    expect(await otpCount(request, fixture, 0)).toBe(2);

    await page.getByLabel("Verification code").fill("111111");
    await page.getByRole("button", { name: "Verify OTP" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Invalid OTP" })).toBeVisible();
    await expectOtpStep(page, fixture.phones[0]);
    await expect(page.getByLabel("Phone number")).toHaveCount(0);
    await page.getByLabel("Verification code").fill("123456");
    await page.getByRole("button", { name: "Verify OTP" }).click();
    await expect(page).toHaveURL(/\/onboarding\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(target);
    await page.goto(target);
    await expect(page).toHaveURL(/\/onboarding\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe(target);
    await expect(page.getByLabel("Full Name")).toBeVisible();
    await expectNoProgressLabels(page);
    await page.getByPlaceholder("Enter your full name").fill("Customer Auth Tester");
    await page.getByRole("button", { name: /Complete Onboarding/ }).click();
    const targetUrl = new URL(target, page.url()).href;
    await expect(page).toHaveURL(targetUrl);
    await expect(page.getByRole("combobox", { name: "Status" })).toHaveValue("completed");
    await expect(page.getByRole("combobox", { name: "Rows per page" })).toHaveValue("10");

    const context = page.context();
    const previousRefresh = (await context.cookies()).find(({ name }) => name === COOKIE_NAMES.REFRESH_TOKEN);
    expect(Boolean(previousRefresh?.value && previousRefresh.httpOnly)).toBe(true);
    await context.clearCookies({ name: COOKIE_NAMES.ACCESS_TOKEN });
    await page.reload();
    await expect(page).toHaveURL(targetUrl);
    const renewedCookies = await context.cookies();
    const rotatedRefresh = renewedCookies.find(({ name }) => name === COOKIE_NAMES.REFRESH_TOKEN);
    expect(Boolean(rotatedRefresh?.value && rotatedRefresh.value !== previousRefresh?.value)).toBe(true);
    expect(renewedCookies.some(({ name }) => name === COOKIE_NAMES.ACCESS_TOKEN)).toBe(true);
    await page.reload();
    await expect(page).toHaveURL(targetUrl);

    await page.goto(`/login?next=${encodeURIComponent("/\n/evil.example")}`);
    await expect(page).toHaveURL(/\/dashboard\/overview$/);
    await page.goto("/admin/overview");
    await expect(page).toHaveURL(/\/admin\/login/);
  } finally {
    expect((await request.post(`${fixtureApi}/${fixture.id}/cleanup`)).ok()).toBe(true);
  }
});

test("checkout resends and ignores completion of an in-flight resend when dismissed", async ({ page, request }) => {
  const fixture = await createFixture(request);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    await page.goto(`/venues/${fixture.slug}/book?date=${fixture.date}`);
    const court = page.getByRole("region", { name: new RegExp(fixture.court) });
    const hydrationErrors = [];
    page.on("pageerror", error => hydrationErrors.push(error.message));
    await court.getByRole("button", { name: /^11:00 AM/i }).click();
    const proceed = page.getByRole("button", { name: "Proceed to Pay" });
    await expect(proceed).toBeEnabled();
    await page.reload();
    await expect(court.getByRole("button", { name: /^11:00 AM.*selected/i })).toBeVisible();
    await expect(proceed).toBeEnabled();
    expect(hydrationErrors).toEqual([]);
    await proceed.click();
    const dialog = page.getByRole("dialog", { name: "Booking checkout" });
    await dialog.getByLabel("Phone number").fill(fixture.phones[1]);
    await dialog.getByRole("button", { name: /Send OTP/ }).click();
    await expectOtpStep(dialog, fixture.phones[1]);
    await finishCooldown(page, request, fixture, 1);
    await dialog.getByRole("button", { name: "Resend Code", exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText("Verification code resent.");
    expect(await otpCount(request, fixture, 1)).toBe(2);

    await finishCooldown(page, request, fixture, 1);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const delayAction = async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) await held;
      await route.continue();
    };
    const bookingPath = /\/venues\/[^/]+\/book/;
    await page.route(bookingPath, delayAction);
    await dialog.getByRole("button", { name: "Resend Code", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Sending code…" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Verify OTP" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close checkout" }).first().click();
    await expect(dialog).toHaveCount(0);
    release();
    await expect.poll(() => otpCount(request, fixture, 1)).toBe(3);
    await page.unroute(bookingPath, delayAction);
    await expect(dialog).toHaveCount(0);

    // The original slot selection survives dismissal and opening checkout again.
    await page.getByRole("button", { name: "Proceed to Pay" }).click();
    await dialog.getByLabel("Phone number").fill(fixture.phones[1]);
    await dialog.getByRole("button", { name: /Send OTP/ }).click();
    await expectOtpStep(dialog, fixture.phones[1]);
    await dialog.getByLabel("Verification code").fill("123456");
    await dialog.getByRole("button", { name: "Verify OTP" }).click();
    await expect(dialog.getByRole("heading", { name: "Confirm Booking" })).toBeVisible();
    await expect(dialog).toContainText("11:00 AM");
  } finally {
    expect((await request.post(`${fixtureApi}/${fixture.id}/cleanup`)).ok()).toBe(true);
  }
});

test("the dashboard recovers a hold created before waiver acceptance", async ({ page, context, request }) => {
  const fixture = await createFixture(request);
  const api = new URL(fixtureApi).origin + "/api/v1";
  try {
    await page.goto("/login?next=/dashboard/overview");
    await page.getByLabel("Phone number").fill(fixture.phones[1]);
    await page.getByRole("button", { name: /Send OTP/ }).click();
    await page.getByLabel("Verification code").fill("123456");
    await page.getByRole("button", { name: "Verify OTP" }).click();
    await expect(page).toHaveURL(url => url.pathname === "/dashboard/overview");
    const access = (await context.cookies()).find(cookie => cookie.name === COOKIE_NAMES.ACCESS_TOKEN);
    expect(access).toBeDefined();
    const headers = { Authorization: `Bearer ${access.value}` };
    const hold = await request.post(`${api}/bookings/hold`, {
      headers,
      data: { venue_id: fixture.venueId, court_ids: [fixture.courtId], slot_date: fixture.date, slot_start_times: ["11:00"] },
    });
    expect(hold.status()).toBe(201);
    const { booking_id: bookingId } = (await hold.json()).data;
    const status = async () => {
      const response = await request.get(`${api}/bookings/${bookingId}`, { headers });
      expect(response.ok()).toBe(true);
      return (await response.json()).data;
    };

    await page.close();
    const fresh = await context.newPage();
    await fresh.goto("/dashboard/overview");
    const resume = fresh.getByRole("link", { name: "Resume checkout" });
    await expect(resume).toHaveAttribute("href", `/booking/${bookingId}`);
    await resume.click();
    const proceed = fresh.getByRole("button", { name: "Continue payment" });
    await expect(proceed).toBeDisabled();
    expect(await status()).toMatchObject({ waiver_accepted: false, payments: [] });
    await fresh.getByRole("checkbox").press("Space");
    await proceed.click();
    await expect.poll(async () => (await status()).payments?.[0]?.status).toBe("order_pending");
    expect(await status()).toMatchObject({ id: bookingId, waiver_accepted: true });
  } finally {
    expect((await request.post(`${fixtureApi}/${fixture.id}/cleanup`)).ok()).toBe(true);
  }
});

for (const scenario of [
  "opens automatically", "offers Retry", "stops on dismissal", "stops on expiry", "rejects a server-expired hold on resume",
  "recovers from a closed tab", "recovers a failed attempt", "waits while payment is settling",
]) {
  test(`pending Razorpay order ${scenario} without duplicating the booking or order`, async ({ page, context, request }) => {
    const fixture = await createFixture(request);
    const order = async (ready = false, expire = false, attempt) => {
      const response = await request.post(`${fixtureApi}/${fixture.id}/order`, { data: { ready, expire, attempt } });
      expect(response.ok()).toBe(true);
      const state = await response.json();
      expect(state).toMatchObject({ bookings: 1, payments: 1, orders: 1 });
      return state;
    };
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.clock.install();
      await context.addInitScript(() => {
        window.openedOrders = [];
        window.Razorpay = class {
          constructor(options) { window.checkoutOptions = options; }
          on() {}
          open() { window.openedOrders.push(window.checkoutOptions.order_id); }
        };
      });
      let court = fixture.court;
      if (scenario === "opens automatically") {
        expect((await request.post(`${fixtureApi}/${fixture.id}/next-court`)).ok()).toBe(true);
        court = "Newly available court";
      }
      await page.goto(`/venues/${fixture.slug}/book?date=${fixture.date}`);
      await page.getByRole("region", { name: new RegExp(court) }).getByRole("button", { name: /^11:00 AM/i }).click();
      await page.getByRole("button", { name: "Proceed to Pay" }).click();
      const dialog = page.getByRole("dialog", { name: "Booking checkout" });
      await dialog.getByLabel("Phone number").fill(fixture.phones[1]);
      await dialog.getByRole("button", { name: /Send OTP/ }).click();
      await dialog.getByLabel("Verification code").fill("123456");
      await dialog.getByRole("button", { name: "Verify OTP" }).click();
      await dialog.getByRole("checkbox").press("Space");
      await expect(dialog.getByRole("checkbox")).toBeChecked();
      await dialog.getByRole("button", { name: /^Pay ₹/ }).click();
      await expect(dialog.getByRole("button", { name: "Preparing your payment…" })).toBeDisabled();
      const timer = dialog.getByRole("timer");
      const before = await timer.innerText();
      const initial = await order();
      expect(initial.paymentStatus).toBe("order_pending");
      await page.clock.fastForward(2500);
      await expect(timer).not.toHaveText(before);
      expect(await page.evaluate(() => window.openedOrders)).toEqual([]);

      if (scenario === "rejects a server-expired hold on resume") {
        await dialog.getByRole("button", { name: "Close checkout" }).first().click();
        await expect(page.getByRole("button", { name: "Resume checkout" })).toBeVisible();
        const pageErrors = [];
        page.on("pageerror", error => pageErrors.push(error.message));
        await page.reload();
        const resume = page.getByRole("link", { name: "Resume checkout" });
        await expect(resume).toHaveAttribute("href", `/booking/${initial.bookingId}`);
        expect(pageErrors).toEqual([]);
        await resume.click();
        await expect(page.getByRole("heading", { name: "Payment Pending" })).toBeVisible();
        const proceed = page.getByRole("button", { name: "Continue payment" });
        await expect(proceed).toBeEnabled();
        await order(false, true);
        await proceed.click();
        await expect(page.getByRole("heading", { name: "Slot Hold Expired" })).toBeVisible();
        expect(await page.evaluate(() => window.openedOrders)).toEqual([]);
        expect((await order()).bookingStatus).toBe("expired");
        return;
      }

      if (["recovers from a closed tab", "recovers a failed attempt", "waits while payment is settling"].includes(scenario)) {
        const failed = scenario === "recovers a failed attempt";
        const settling = scenario === "waits while payment is settling";
        await order(true);
        await expect.poll(() => page.evaluate(() => window.openedOrders)).toEqual([initial.orderId]);
        if (failed || settling) await order(false, false, failed ? "failed" : "authorized");
        const calendar = page.url();
        await page.close();

        const fresh = await context.newPage();
        await fresh.goto(calendar);
        expect(await fresh.evaluate(() => Object.keys(window.sessionStorage).some(key => key.startsWith("pb:hold:")))).toBe(false);
        const resume = fresh.getByRole("link", { name: "Resume checkout" });
        await expect(resume).toHaveAttribute("href", `/booking/${initial.bookingId}`);
        await fresh.reload();
        await resume.click();
        await expect(fresh.getByRole("heading", { name: failed ? "Payment Failed" : "Payment Pending" })).toBeVisible();
        await expect(fresh.getByText(court, { exact: false }).first()).toBeVisible();
        await expect(fresh.getByRole("checkbox")).toHaveCount(0);

        const proceed = fresh.getByRole("button", { name: failed ? "Try Again" : "Continue payment", exact: true });
        if (settling) {
          await proceed.click();
          await expect(fresh.getByRole("heading", { name: "Processing Payment" })).toBeVisible();
          expect(await fresh.evaluate(() => window.openedOrders)).toEqual([]);
          expect((await order()).expiresAt).toBe(initial.expiresAt);
          await order(false, false, "clear");
          await fresh.getByRole("button", { name: "Check and continue" }).click();
        } else if (failed) {
          await proceed.click();
        } else {
          const second = await context.newPage();
          await second.goto(fresh.url());
          await Promise.all([proceed.click(), second.getByRole("button", { name: "Continue payment", exact: true }).click()]);
          await expect.poll(() => second.evaluate(() => window.openedOrders)).toEqual([initial.orderId]);
          await second.close();
        }

        await expect.poll(() => fresh.evaluate(() => window.openedOrders)).toEqual([initial.orderId]);
        expect(await fresh.evaluate(() => window.checkoutOptions.amount)).toBe(initial.amount);
        expect((await order()).expiresAt).toBe(initial.expiresAt);
        await fresh.evaluate(proof => window.checkoutOptions.handler(proof), initial.proof);
        await expect(fresh.getByText(/Booking Confirmed/i).first()).toBeVisible();
        expect(await order()).toMatchObject({ bookingId: initial.bookingId, bookingStatus: "confirmed", paymentStatus: "success", orderId: initial.orderId });
        await fresh.goto(calendar);
        await expect(fresh.getByRole("link", { name: "Resume checkout" })).toHaveCount(0);
        return;
      }

      if (scenario === "stops on dismissal" || scenario === "stops on expiry") {
        if (scenario === "stops on dismissal") {
          await dialog.getByRole("button", { name: "Close checkout" }).first().click();
          await expect(page.getByRole("button", { name: "Resume checkout" })).toBeVisible();
        } else {
          await page.clock.fastForward(601000);
          await expect(dialog.getByText("Your payment window has expired")).toBeVisible();
        }
        await order(true);
        await page.clock.fastForward(5000);
        expect(await page.evaluate(() => window.openedOrders)).toEqual([]);
        return;
      }

      if (scenario === "offers Retry") {
        await page.clock.fastForward(21000);
        await expect(dialog.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
        await expect(timer).toBeVisible();
        expect(await page.evaluate(() => window.openedOrders)).toEqual([]);
        await dialog.getByRole("button", { name: "Retry", exact: true }).click();
        await expect(dialog.getByRole("button", { name: "Preparing your payment…" })).toBeDisabled();
        expect((await order()).paymentStatus).toBe("order_pending");
      }
      await order(true);
      await page.clock.fastForward(2500);
      await expect.poll(() => page.evaluate(() => window.openedOrders)).toEqual([initial.orderId]);
      expect(await page.evaluate(() => window.checkoutOptions.amount)).toBe(initial.amount);
      await page.evaluate(proof => window.checkoutOptions.handler(proof), initial.proof);
      await expect(page).toHaveURL(new RegExp(`/booking/${initial.bookingId}$`));
      await expect(page.getByText(/Booking Confirmed/i).first()).toBeVisible();
      expect(await order()).toMatchObject({ bookingStatus: "confirmed", paymentStatus: "success", orderId: initial.orderId });
    } finally {
      expect((await request.post(`${fixtureApi}/${fixture.id}/cleanup`)).ok()).toBe(true);
    }
  });
}
