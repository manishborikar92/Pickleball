import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const checkoutModule = new URL("../src/lib/services/razorpayCheckout.js", import.meta.url);
const sdkScript = "https://checkout.razorpay.com/v1/checkout.js";
const origin = "http://checkout.test";

const testSdk = `
  window.Razorpay = class {
    constructor(options) {
      window.checkoutOptions = options;
      this.options = options;
      this.dialog = document.querySelector("dialog");
    }
    on(event, handler) {
      if (event === "payment.failed") this.onFailure = handler;
    }
    open() {
      this.dialog.querySelector('#reject').onclick = () => this.onFailure();
      this.dialog.querySelector('#close').onclick = () => {
        this.dialog.close();
        this.options.modal.ondismiss();
      };
      this.dialog.querySelector('#pay').onclick = () => {
        this.dialog.close();
        this.options.handler({
          razorpay_order_id: this.options.order_id,
          razorpay_payment_id: 'pay_fixture',
          razorpay_signature: 'fixture-proof',
        });
        this.options.modal.ondismiss();
      };
      this.dialog.showModal();
    }
  };
`;

test.beforeEach(async ({ page }) => {
  await page.route(`${origin}/checkout.js`, async (route) => {
    await route.fulfill({ contentType: "text/javascript", body: await readFile(checkoutModule, "utf8") });
  });
  await page.route(`${origin}/`, (route) => route.fulfill({
    contentType: "text/html",
    body: `
      <button id="open">Open checkout</button>
      <dialog aria-label="Gateway checkout">
        <button id="reject">Reject payment</button>
        <button id="close">Close checkout</button>
        <button id="pay">Submit payment</button>
      </dialog>
      <output id="result"></output>
      <output id="failure"></output>
      <script type="module">
        import { openRazorpayCheckout } from "/checkout.js";
        document.querySelector("#open").onclick = async () => {
          document.querySelector("#result").textContent = "";
          try {
            const result = await openRazorpayCheckout({
              keyId: "rzp_test_fixture",
              orderId: "order_fixture",
              amountMinor: 12500,
              currency: "INR",
              expiresAt: new Date(Date.now() + 60000).toISOString(),
            }, { onFailure: () => document.querySelector("#failure").textContent = "Attempt failed" });
            document.querySelector("#result").textContent = JSON.stringify(result);
          } catch (error) {
            document.querySelector("#result").textContent = error.message;
          }
        };
      </script>`,
  }));
});

test("dismisses Checkout and restores focus, then retries after a failed attempt", async ({ page }) => {
  await page.route(sdkScript, (route) => route.fulfill({ contentType: "text/javascript", body: testSdk }));
  await page.goto(origin);
  const open = page.getByRole("button", { name: "Open checkout" });
  const close = page.getByRole("button", { name: "Close checkout" });
  const result = page.locator("#result");

  await open.click();
  await close.click();
  await expect(result).toHaveText('{"kind":"dismissed"}');
  await expect(open).toBeFocused();

  await open.click();
  await page.getByRole("button", { name: "Reject payment" }).click();
  await expect(page.locator("#failure")).toHaveText("Attempt failed");
  await expect(result).toBeEmpty();
  await close.click();
  await expect(result).toHaveText('{"kind":"failed"}');

  await open.click();
  await page.getByRole("button", { name: "Submit payment" }).click();
  await expect(result).toHaveText(JSON.stringify({
    kind: "submitted",
    proof: { razorpay_order_id: "order_fixture", razorpay_payment_id: "pay_fixture", razorpay_signature: "fixture-proof" },
  }));
  const options = await page.evaluate(() => {
    const { key, order_id, amount, currency, config } = window.checkoutOptions;
    return { key, order_id, amount, currency, instruments: config.display.blocks.upi_only.instruments };
  });
  expect(options).toEqual({
    key: "rzp_test_fixture", order_id: "order_fixture", amount: 12500, currency: "INR", instruments: [{ method: "upi" }],
  });
  await expect(open).toBeFocused();
});

test("can retry loading the gateway script after a network error", async ({ page }) => {
  let attempts = 0;
  await page.route(sdkScript, (route) => {
    attempts += 1;
    return attempts === 1 ? route.abort() : route.fulfill({ contentType: "text/javascript", body: testSdk });
  });
  await page.goto(origin);
  const open = page.getByRole("button", { name: "Open checkout" });
  await open.click();
  await expect(page.locator("#result")).toHaveText("Checkout could not load. Please try again.");

  await open.click();
  await expect(page.getByRole("dialog", { name: "Gateway checkout" })).toBeVisible();
  expect(attempts).toBe(2);
});
