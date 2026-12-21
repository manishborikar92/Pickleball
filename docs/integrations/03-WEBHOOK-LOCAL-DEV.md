# Webhook Local Development Guide — Razorpay + Hookdeck

## Overview

Razorpay sends server-to-server callbacks for payment and refund events. Its servers reach the public Hookdeck source URL, and Hookdeck forwards the signed requests to the local Express server.

```
Razorpay ──signed callback──▶ Hookdeck ──tunnel──▶ localhost:5000
```

## Prerequisites

| Requirement | Details |
| --- | --- |
| Node.js | Use the version specified in the server package |
| Running API | Explicitly approved local test API connected to an isolated scratch schema, default port 5000 |
| Hookdeck CLI | [Installation instructions](https://hookdeck.com/docs/cli#installation) |
| Razorpay Test Mode | Test API keypair and an independent webhook secret in the ignored `server/.env.local` |

## 1. Install Hookdeck CLI

```bash
# Homebrew on macOS
brew install hookdeck

# Scoop on Windows
scoop bucket add hookdeck https://github.com/hookdeck/scoop-hookdeck-cli.git
scoop install hookdeck

# npm on any supported OS
npm install hookdeck-cli -g
```

Check the installation with `hookdeck version`.

## 2. Authenticate

Run the following in `server/` and follow the browser prompt. The CLI stores its credentials in the ignored config file.

```bash
hookdeck --hookdeck-config .env.hookdeck.toml login
```

## 3. Start the webhook tunnel

```bash
hookdeck --hookdeck-config .env.hookdeck.toml listen 5000 pickleball-razorpay-test --path /api/v1/payments/webhooks/razorpay --no-healthcheck
```

Hookdeck prints the public Source URL and forwards to `http://localhost:5000/api/v1/payments/webhooks/razorpay`. Use a connection without transformations so the original request bytes and signature headers reach the API.

## 4. Configure Razorpay Test Mode

Use the [Razorpay Test Mode setup guide](04-RAZORPAY-TEST-SETUP.md) to set the Dashboard URL, webhook secret, event subscriptions, and capture settings.

## 5. Verify end to end

1. Start the API and keep the Hookdeck listener running.
2. Complete a Test Mode payment through the frontend Checkout.
3. In Hookdeck, confirm delivery to the local path returned HTTP 204.
4. In PostgreSQL, check the matching event in `razorpay_webhook_events` for a populated `processed_at`. An accepted event can still be awaiting processing.
5. Compare the order and payment IDs in the Dashboard and verify the booking state in the app.

## 6. Hookdeck Dashboard features

| Feature | Use |
| --- | --- |
| Events | Inspect deliveries and their response status |
| Replay | Redeliver the original Test Mode webhook and verify that ledger and booking counts stay stable |
| Filters | Route event types to specific destinations while preserving request bytes |

Open the [Hookdeck Dashboard](https://dashboard.hookdeck.com/).

## 7. Troubleshooting

| Symptom | Check |
| --- | --- |
| No inbound event | Dashboard Test Mode and enabled event list, public source URL, and tunnel connection |
| Local 401 | The same webhook secret is configured on both sides, and forwarded bytes and signature header are intact |
| Local 404 | The listener forwards to the running API port and webhook path |
| Accepted event with no final state | Check pending work and `last_error_code`, then compare the Razorpay payment or refund in the Dashboard |

## 8. Environment variable reference

Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in the ignored server environment. The webhook secret must match the one configured for the Test Mode webhook. See the [Razorpay integration specification](02-PAYMENT-INTEGRATION.md) for signature verification, recovery, and refunds.

## 9. Production notes

Configure the deployed API's public HTTPS route, `/api/v1/payments/webhooks/razorpay`, in the matching Razorpay Dashboard mode. Configure the corresponding webhook secret in that server's private environment.
