# Baseline Arena — Infrastructure Setup Guide

**Prepared by:** Manish Borikar
**Purpose:** Step-by-step guide to purchase and configure all services for the Baseline Arena platform.
**Deployment tool:** Dokploy (application and server management) + Cloudflare DNS/CDN
**Total estimated time:** 2–3 hours (first-time setup)

---

## Services Overview

| Service | Purpose | Cost | Official Link |
|---|---|---|---|
| GoDaddy | Domain name | ₹117/year | https://www.godaddy.com |
| Hetzner Cloud | VM — existing API and database; frontend Node.js runtime subject to capacity check | ~₹537/month (planning estimate) | https://www.hetzner.com/cloud |
| Dokploy | Server deployment & management | Free | https://dokploy.com |
| Cloudflare | DNS, CDN, DDoS protection | Free | https://www.cloudflare.com |
| Meta Cloud API | WhatsApp messaging | Pay-per-use | https://developers.facebook.com/docs/whatsapp/cloud-api |
| Razorpay | Payment gateway | Account pricing | [Razorpay Pricing](https://razorpay.com/pricing/) |
| Resend | Existing admin account lifecycle email | Existing account pricing | https://resend.com |
| MapTiler | Existing frontend map tiles | Existing account pricing | https://www.maptiler.com |

> **Frontend note:** The current Next.js application requires a full Node.js-compatible runtime for Server Actions, authenticated rendering, proxy and Cache Components. Confirm the existing Dokploy environment can run a separate web application alongside the API and database, including available memory and build capacity, before deployment. Cloudflare DNS/CDN remains in the planned stack. Static Cloudflare Pages deployment and new hosting adapters are outside the approved scope. This guide describes the proposed configuration; live deployment and capacity have yet to be verified.

---

## Architecture Overview

```
User (India)
    │
    └──► Cloudflare CDN/Proxy (frontend and API domains)
              │
              └──► Hetzner CX23, Germany
                        ├── Dokploy
                        ├── Next.js Node.js frontend (capacity to verify)
                        ├── Node.js API
                        └── PostgreSQL
```

---

## Step 1 — Buy a Domain on GoDaddy

**Link:** https://www.godaddy.com
**Cost:** ₹117 (₹99 + 18% GST) — Year 1 promotional rate

1. Go to https://www.godaddy.com
2. Search for `baselinearena.in` if it has not already been registered
3. Add to cart → checkout — **skip all extras** (email, privacy, etc.)
4. Complete payment
5. After purchase, go to **My Products → DNS** — you'll update nameservers in Step 3

> **Tip:** `.in` domains are cheaper and work well for an India-based platform.

---

## Step 2 — Create a Hetzner Account & Launch Your VM

**Link:** https://www.hetzner.com/cloud
**Docs:** https://docs.hetzner.com/cloud
**Cost:** €3.99/month ≈ ₹447/month (CX23, Germany/Finland)

### 2.1 Create Account
1. Go to https://www.hetzner.com/cloud and click **Get Started**
2. Sign up and verify your email
3. Add a payment method (international credit/debit card accepted)

### 2.2 Create a Project
1. In the Hetzner Cloud Console, click **+ New Project**
2. Name it `baseline-arena`

### 2.3 Create the Server (VM)
1. Inside the project, click **+ Add Server**
2. Configure as follows:

| Setting | Selection |
|---|---|
| **Location** | Nuremberg or Helsinki (Germany / Finland) |
| **Image** | Ubuntu 24.04 LTS |
| **Type** | Shared vCPU → x86 → **CX23** (€3.99/month) |
| **Networking** | Enable IPv4 and IPv6 |
| **SSH Keys** | Add your SSH public key |
| **Backups** | ✅ Enable Automated Backups (+20% ≈ ₹90/month) |
| **Name** | `baseline-arena-server` |

3. Click **Create & Buy Now**
4. Note down the server's **public IP address**

> **Docs:** https://docs.hetzner.com/cloud/servers/getting-started/creating-a-server

### 2.4 Set Up a Firewall
1. Go to **Firewalls → Create Firewall** in the left panel
2. Add the following inbound rules:

| Protocol | Port | Purpose |
|---|---|---|
| TCP | 22 | SSH |
| TCP | 80 | HTTP |
| TCP | 443 | HTTPS |
| TCP | 3000 | Dokploy dashboard (restrict after setup) |

3. Apply the firewall to your server

> **Docs:** https://docs.hetzner.com/cloud/firewalls/getting-started/creating-a-firewall

---

## Step 3 — Set Up Cloudflare (DNS & CDN)

**Link:** https://www.cloudflare.com
**Cost:** Free

### 3.1 Create a Cloudflare Account
1. Go to https://www.cloudflare.com and click **Sign Up**
2. Enter your email and create a password

### 3.2 Add Your Domain to Cloudflare
1. In the Cloudflare dashboard, click **Add a Site**
2. Enter your domain and select the **Free plan**
3. Add the following DNS records:

| Type | Name | Content | Proxy | Purpose |
|---|---|---|---|---|
| A | `api` | `<your Hetzner IP>` | Proxied ☁️ | Backend API |

> Configure the root domain (`@`) in Step 6 once the compatible frontend runtime is confirmed. If `www` is used, redirect it to `baselinearena.in`.

4. Cloudflare will give you **two nameservers**
5. Go to GoDaddy → **My Products → DNS → Nameservers → Change** → enter Cloudflare's nameservers
6. DNS propagation takes 5–30 minutes

> **Docs:** https://developers.cloudflare.com/dns/zone-setups/full-setup/setup

### 3.3 Media storage (deferred)

Court images are served from the static frontend assets. Cloudflare R2, dynamic court image uploads and review photo uploads are deferred. No bucket or storage credentials are required in the current scope.

---

## Step 4 — Install Dokploy on Your Server

**Docs:** https://docs.dokploy.com/docs/core
**Cost:** Free

### 4.1 SSH Into Your Server
```bash
ssh root@<your-hetzner-ip>
```

### 4.2 Run the Dokploy Installer
```bash
curl -sSL https://dokploy.com/install.sh | sh
```

This single command automatically:
- Installs Docker
- Sets up Traefik (reverse proxy + automatic SSL)
- Starts the Dokploy dashboard on port 3000

### 4.3 Access the Dashboard
1. Open: `http://<your-hetzner-ip>:3000`
2. Create your **admin account** (email + password)
3. Save these credentials securely

> **Docs:** https://docs.dokploy.com/docs/core/get-started/installation

---

## Admin lifecycle email

The invitation and recovery endpoints use a separate transactional sender. Keep `ADMIN_AUTH_EMAIL_MODE=disabled` until the production configuration and live check are authorized. The API returns a service-unavailable response for email initiation in this mode.

1. Verify the sender domain in Resend and configure its sending DNS records. Use a restricted send-only `RESEND_API_KEY` and set `ADMIN_AUTH_EMAIL_FROM` to an address on the verified domain. Disable click and open tracking for the authentication sender.
2. Set `FRONTEND_BASE_URL` to the public HTTPS origin without a path, and include that exact origin in `ALLOWED_ORIGINS`. Keep tokens out of proxy logs, access analytics, and referrers on `/admin/activate` and `/admin/reset-password`.
3. Provide `ADMIN_AUTH_OUTBOX_KEY` as an independently generated 32-byte secret encoded in 64 hex characters. Store it in the secret manager and share it across the API and scheduler instances. Drain pending jobs before rotating it. After an emergency rotation, reissue outstanding invitations and let admins request new resets.
4. Apply the committed migrations during the coordinated rollout. The admin lifecycle schema is included in the [consolidated baseline](03-DATABASE-OPERATIONS.md#4-database-migrations-and-initialization). Keep the in-process scheduler enabled on at least one API instance. Configure ingress rate limits for authenticated and public lifecycle traffic with the deployed proxy trust settings.
5. Set `ADMIN_AUTH_EMAIL_MODE=resend` in the authorized environment. Monitor `admin:email_accepted`, `admin:email_failed`, `admin:email_queue_error`, and scheduler health. Acceptance is a provider outcome. Verify actual delivery through Resend or an approved recipient before relying on it. Use a replacement invitation after the cooldown if the first link needs to be retired.

The first-install seed reads `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` from the environment. On an empty application schema, it creates launch configuration and the first super admin with a temporary password and requires a password change on first login. Reseeding initialized application data validates configuration and reports discrepancies without changing records. Remove those bootstrap secrets after successful first sign-in and password change. Provision later admins from `/admin/users`.

Account management and customer support use the administrative user management schema in the consolidated baseline. Verify reset mail and replacement-phone OTP delivery using authorized test recipients before enabling the production workflows. Apply ingress redaction to authentication payloads and customer lookup query strings. A wallet-credit utility notification requires an approved template containing the credit amount and resulting balance.

## Step 5 — Deploy Backend & Database via Dokploy

### 5.1 Connect GitHub
1. In Dokploy, go to **Settings → Git Providers → Add GitHub**
2. Complete the OAuth flow to connect your GitHub account

> **Docs:** https://docs.dokploy.com/docs/core/git-providers/github

### 5.2 Create a Project
1. Go to **Projects → Create Project**
2. Name it `Baseline Arena`

### 5.3 Deploy the Backend (Node.js API)
1. Inside the project, click **Create Service → Application**
2. Select **GitHub** and pick the repository with `server/` as the application directory.
3. Use Node.js 24, install with `npm ci --include=dev` for the build and migration stages, generate the client with `npm run prisma:generate`, and start with `npm start`. Prisma CLI is a development dependency, so the release migration job needs it available even when `NODE_ENV=production`. Apply committed migrations using `npm run prisma:deploy` as a coordinated deployment step. The equivalent root command is `npm run db:deploy`. Author new migrations locally with `npm run db:migrate` when shadow database use is permitted, then review and commit the SQL before deploying. See the [development and production migration workflows](03-DATABASE-OPERATIONS.md#development-and-production-migration-workflows).
4. Set the **port** your app listens on (e.g., `5000`)
5. Under **Environment Variables**, add all required variables (see checklist below)
6. Under **Domains**, add `api.baselinearena.in` — SSL is issued automatically
7. Click **Deploy**

> **Docs:** https://docs.dokploy.com/docs/core/applications/overview

### 5.4 Create the PostgreSQL Database
1. Inside the project, click **Create Service → Database → PostgreSQL**
2. Set a database name, username, and strong password
3. Click **Create**
4. Copy the **internal connection string** and add it as `DATABASE_URL` in your app's environment variables

> **Docs:** https://docs.dokploy.com/docs/core/databases/postgresql

### 5.5 Enable Database Backups
1. In the database service, go to **Backups**
2. Enable and schedule daily backups (e.g., 2 AM)
3. Use the existing approved encrypted backup destination. For the pre-launch development reset verify archive integrity and readability. A separate restore exercise requires explicit authorization and an approved target.

> **Docs:** https://docs.dokploy.com/docs/core/databases/backups

### 5.6 Set Up Auto-Deploy from GitHub
1. In your app service, go to **Deployments → Webhooks** and copy the webhook URL
2. In GitHub, go to your repo → **Settings → Webhooks → Add webhook** → paste the URL
3. Every push to your main branch now triggers an automatic deployment

---

## Step 6 — Deploy the Next.js Frontend using the existing runtime

### 6.1 Confirm Runtime and Capacity

Confirm that the existing deployment environment supports the full Next.js 16 Node.js runtime and has capacity to build and run the web application alongside the API and PostgreSQL. If it does, create a separate Dokploy application using this repository and `web/` as the application directory. Resolve any capacity or deployment blocker before authorizing rollout.

### 6.2 Configure Build Settings

- Node.js 24, build-stage install command `npm ci --include=dev` so the Next.js build tools are available
- Build command `npm run build`
- Start command `npm start`, with the configured web port (default 3000)

### 6.3 Add Environment Variables

Configure the web application at build and runtime with `API_BASE_URL=https://api.baselinearena.in`, and the existing MapTiler key. Configure secure cookies for HTTPS and trusted Server Action origins if the proxy requires them.

### 6.4 Connect the Canonical Domain

Configure the web application domain as `baselinearena.in`, with the DNS record pointing to the confirmed deployment endpoint. Verify HTTPS, API CORS, cookie/session behavior, authenticated pages, Server Actions and checkout from the deployed origin. Keep `api.baselinearena.in` for the API.

---

## Step 7 — Set Up WhatsApp Cloud API (Meta)

**Link:** https://developers.facebook.com/docs/whatsapp/cloud-api/get-started
**Cost:** Pay-per-message (see Costing Analysis)

1. Go to https://developers.facebook.com → **My Apps → Create App → Business**
2. Add the **WhatsApp** product to your app
3. Use the free test number under **WhatsApp → Getting Started** for development
4. For production, complete **Meta Business Verification:**
   - Go to https://business.facebook.com → **Business Settings → Security Centre**
   - Submit GST certificate or Udyam registration document
5. Once verified, go to **WhatsApp → Phone Numbers → Add phone number**
6. Set up a **Meta billing account** with a prepaid balance
7. Note your **Phone Number ID** and **Access Token** — add to Dokploy environment variables

> **Pricing:** https://developers.facebook.com/docs/whatsapp/pricing

---

## Step 8 — Set up Razorpay

Follow the [Razorpay Test Mode setup](../integrations/04-RAZORPAY-TEST-SETUP.md) on a non-production environment. Configure the private API environment and the HTTPS webhook for each Razorpay mode separately. See the [payment integration](../integrations/02-PAYMENT-INTEGRATION.md) for signing, refunds, and recovery.

## Environment Variables Checklist

**Backend — add in Dokploy → Application → Environment Variables or the connected secret manager:**
```
# Database (from Dokploy PostgreSQL service)
DATABASE_URL=postgresql://<DB_USER>:<DB_PASSWORD>@<INTERNAL_DB_HOST>:5432/<DB_NAME>
# Independently generated secret for this deployment
JWT_ACCESS_SECRET=<DEPLOYMENT_JWT_SECRET>

# WhatsApp (Meta Cloud API)
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=

# Scheduled Notifications (ADR-011)
NOTIFICATIONS_TRANSPORT_MODE=dry_run
NOTIFICATIONS_MAX_ATTEMPTS=5
NOTIFICATIONS_DISPATCH_LIMIT=50
WHATSAPP_REMINDER_T24_TEMPLATE_NAME=
WHATSAPP_REMINDER_T24_TEMPLATE_LANGUAGE=en_US
WHATSAPP_REMINDER_T2H_TEMPLATE_NAME=
WHATSAPP_REMINDER_T2H_TEMPLATE_LANGUAGE=en_US
WHATSAPP_REVIEW_TEMPLATE_NAME=
WHATSAPP_REVIEW_TEMPLATE_LANGUAGE=en_US
WHATSAPP_WALLET_CREDIT_TEMPLATE_NAME=
WHATSAPP_WALLET_CREDIT_TEMPLATE_LANGUAGE=en_US

# Razorpay
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# App
NODE_ENV=production
PORT=5000
FRONTEND_BASE_URL=https://baselinearena.in
ALLOWED_ORIGINS=https://baselinearena.in
CORS_CREDENTIALS=true
```

Use [server/.env.example](../../server/.env.example) as the configuration reference. Supply `NODE_ENV=production` to the API and each production migration or initialization job before execution. For staging, set backend `NODE_ENV=staging` and use separate database, JWT and Razorpay Test Mode credentials. The backend loads its ignored `.env.local` only during development. Deployments should receive credentials through their own environment or secret manager. Activate live provider modes only after approved verification.

**Frontend — configure in the existing Node.js application for both build and runtime:**
```
NODE_ENV=production
API_BASE_URL=https://api.baselinearena.in
NEXT_PUBLIC_MAPTILER_KEY=your_maptiler_api_key_here
```

Use `NODE_ENV=production` for both staging and production Next.js deployments, with the API origin and browser-restricted MapTiler key supplied for the respective deployment. Public Next.js variables are bundled at build time. Keep developer `.env.local` files out of deployment artifacts and keep backend credentials in the API service only.

---

## Full Setup Checklist

**Domain & DNS**
- [ ] Domain purchased on GoDaddy
- [ ] Cloudflare account created and domain added
- [ ] GoDaddy nameservers updated to Cloudflare
- [ ] DNS A record for `api` pointing to Hetzner IP (Cloudflare proxied)

**Server**
- [ ] Hetzner account created and CX23 server launched (Ubuntu 24.04)
- [ ] Hetzner firewall configured (ports 22, 80, 443, 3000)
- [ ] Automated backups enabled on Hetzner
- [ ] Dokploy installed via install script
- [ ] Dokploy admin account created

**Backend (via Dokploy)**
- [ ] GitHub connected in Dokploy
- [ ] Project created in Dokploy
- [ ] Node.js backend deployed and running
- [ ] `api.baselinearena.in` domain added with SSL auto-issued
- [ ] PostgreSQL database created
- [ ] Database backups scheduled
- [ ] GitHub webhook configured for auto-deploy
- [ ] All backend environment variables added

**Frontend (full Next.js runtime)**
- [ ] Existing runtime and build/hosting capacity verified
- [ ] Web application configured with `web/` as its directory
- [ ] Frontend environment variables added
- [ ] Custom domain connected and SSL issued

- [ ] Authentication, Server Actions and checkout verified on the production origin
- [ ] Static court assets, public Gallery image viewing and video playback (including seeking), and public testimonials verified

**Payments & Messaging**
- [ ] Meta Business Verification completed
- [ ] WhatsApp Cloud API phone number added and billing configured
- [ ] OTP authentication template and four existing notification templates approved and live delivery verified
- [ ] Existing Resend sender configuration and live email delivery verified
- [ ] Razorpay merchant account approved and Test Mode verification recorded
- [ ] Live Razorpay credentials and authorized device/payment checks completed before accepting live payments
