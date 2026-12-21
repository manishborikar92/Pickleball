# Razorpay Test Mode setup

Use this guide to configure the Dashboard and local API for a Razorpay Test Mode checkout and webhook verification run.

## 1. Enable Test Mode and create a keypair

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/) and select **Test Mode** using the mode toggle. Check that the Dashboard still shows Test Mode before setting up API keys and webhooks. [Razorpay Test and Live Modes](https://razorpay.com/docs/payments/dashboard/test-live-modes/)
2. Open **Account & Settings → Website and app settings → API Keys → Generate Key**. If you already have the current Test Mode keypair, use it. Regenerating keys can affect other integrations using them. Save the Key Secret securely when it is shown. [Razorpay API Keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/)
3. Open the ignored `server/.env.local` file and fill in the three entries below. For local development, use `API_BASE_URL=http://localhost:5000` in `web/.env.local`. The API will supply the public Key ID with the Checkout order.

| Value | Where to put it |
| --- | --- |
| Test Key ID, beginning with `rzp_test_` | `RAZORPAY_KEY_ID` in `server/.env.local` |
| Key Secret from the same Test Mode keypair | `RAZORPAY_KEY_SECRET` in `server/.env.local` |
| Independent webhook secret generated below | `RAZORPAY_WEBHOOK_SECRET` in `server/.env.local` and **Secret** in the Test Mode webhook form |

Keep local credentials in `server/.env.local`. For deployed staging, supply that environment's Test Mode credentials through the API service's secret store. Use the checked-in `.env.example` files as templates and keep copies of the credentials out of `server/.env.test`, frontend files, chat, screenshots, and tracked files.

## 2. Configure the Test Mode webhook

1. Get a public HTTPS URL for the local API. For the existing Hookdeck workflow, run these commands from the repository root in your PowerShell terminal. The dedicated CLI configuration file is ignored by Git. The health check is disabled here so you can obtain the URL before the local receiver is running. [Hookdeck CLI](https://hookdeck.com/docs/cli)

   ```powershell
   Set-Location server
   hookdeck --hookdeck-config .env.hookdeck.toml login
   hookdeck --hookdeck-config .env.hookdeck.toml listen 5000 pickleball-razorpay-test --path /api/v1/payments/webhooks/razorpay --no-healthcheck
   ```

   Copy the **public Source URL** exactly as Hookdeck prints it. Hookdeck forwards it to `http://localhost:5000/api/v1/payments/webhooks/razorpay`. Keep the source and destination available for the browser test. Use a connection without transformations so the original Razorpay body and signature headers reach the API. If you already have a public test API or direct tunnel, use its HTTPS URL ending in `/api/v1/payments/webhooks/razorpay`. [Hookdeck signature forwarding](https://hookdeck.com/docs/use-cases/ai-agents/how-to-verify-incoming-webhooks) · [Razorpay local webhook testing](https://razorpay.com/docs/webhooks/validate-test/)

2. Generate a fresh secret in a private terminal. Copy the resulting text into `RAZORPAY_WEBHOOK_SECRET` and into the Dashboard webhook form. Use it only for this Test Mode webhook.

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. In the Razorpay Dashboard, stay in **Test Mode** and open **Account & Settings → Website and app settings → Webhooks → Add New Webhook**. Enter the public URL in **Webhook URL** and your generated secret in **Secret**. If you want delivery-failure alerts, enter an address you monitor. Select all five events below and choose **Create Webhook**. If prompted for a Test Mode verification code, use the code in Razorpay's setup instructions. [Set Up and Edit Payments Webhooks](https://razorpay.com/docs/webhooks/setup-edit-payments/)

   - `payment.captured`
   - `payment.failed`
   - `order.paid`
   - `refund.processed`
   - `refund.failed`

4. Confirm that the webhook is enabled and that **Account & Settings → Payments and refunds → Capture and refund settings → Payment Capture** shows **Automatic Capture** in Test Mode. If Test Mode does not expose the capture setting, record what the Dashboard shows and verify capture with a Test Mode payment. [Razorpay capture settings](https://razorpay.com/docs/payments/payments/capture-settings/)

## Ready to hand back

- [ ] The Test Mode keypair and independent webhook secret are set in `server/.env.local` for local verification.
- [ ] The Test Mode webhook is enabled with the public HTTPS URL and all five events.
- [ ] Automatic Capture is confirmed, or the capture setting is flagged for verification during the Test Mode run.

During the verification run, check delivery at the public source and confirm the signed event was accepted and processed by the local API. If a public URL is rejected, use a different supported test endpoint from Razorpay's local testing guide. [Validate and Test Webhooks](https://razorpay.com/docs/webhooks/validate-test/)
