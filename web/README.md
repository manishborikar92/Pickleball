# Next.js App Router Frontend

The Next.js 16 App Router frontend provides the user interface, booking dashboard, and administrative console for the Pickleball booking platform.

---

## 1. Responsibilities

- **User Journeys**: Renders booking timelines, consecutive slot grids, onboarding wizards, and dashboards.
- **Optimistic Proxy Routing**: The Next.js custom `proxy.js` performs optimistic cookie-presence checks, coarse redirects, and **proactive token refresh** at the network edge (it refreshes an expired access token before the Server Component render runs).
- **Server-Side Auth**: Authentication is verified in server layouts/pages via `verifySession()`, passed as props to components.
- **Cache Components & PPR**: Uses Next.js 16 Cache Components (`"use cache"`) for static content and Partial Prerendering for dynamic pages.
- **Access Control (RBAC)**: Enforces page routing permissions via server-side `requireRouteAccess()` and proxy cookie checks.
- **Design Tokens**: Renders layouts matching design specifications using a dark theme sports aesthetic with Tailwind CSS 4.

---

## 2. Architecture

### Route Groups
- `(marketing)/` — Static/cached public pages (landing, about, gallery, terms, privacy, support)
- `(booking)/` — Dynamic booking flow (venue selection, checkout, confirmation, pending, failed)
- `(auth)/` — Customer login and onboarding, plus admin login, activation, forgot password, reset password, and forced password change
- `(dashboard)/` — Customer authenticated area (overview, bookings, wallet, rewards, profile)
- `(admin)/` — Admin authenticated area (overview, bookings, users, rewards, schedule, courts, pricing, notifications, documentation)

### Auth Architecture
- **Session check**: Server layouts/pages call `verifySession()` (memoized via React `cache()`), which reads cookies and calls `/api/v1/users/me`
- **Admin tabs**. `lib/admin-navigation.js` defines the available tabs and redirect filters. `AdminTabs` uses the URL for top-level tab selection. The active venue determines accessible panels. Use `/admin/notifications?tab=activity` for delivery history.
- **Pricing**. `/admin/pricing` opens on Base rates. Operators with `edit_pricing` can set ₹ per slot, review the effect of recurring timed discounts and preview prices without coupons or availability checks. Price adjustments and Coupons use the same venue permission. The adjustment form supports active and inactive saves. More options contains environment and priority. Delete rule requires confirmation and refreshes the list before a retry.
- **Admin documentation**. Open Administration → Documentation or visit `/admin/documentation`. The server filters the topic index and screenshots by current venue permissions. Search stays in the browser. See [ADR-018](../docs/adrs/ADR-018-admin-documentation.md).
- **Admin password changes and users**: Restricted sessions use `/admin/change-password` and API-authoritative force status. `/admin/users` provides the venue account directory, invitations, lifecycle controls, customer history, credits and phone changes. Permissions are resolved by the backend, and login shows the actual lockout expiry in IST.

The Playwright admin lifecycle, booking, venue management, pricing, rewards and notification tests run against a built frontend on loopback. Build with `API_BASE_URL=http://127.0.0.1:5501`. The test runner reads the local PostgreSQL connection from `server/.env.local`, creates a disposable database, and applies migrations and seed data before starting Playwright. The configured login needs permission to create databases. Each run cleans up its database on exit. Install Chromium with `npx playwright install chromium` and run `npm run test:e2e`. Set `ADMIN_DESKTOP_AUDIT=1` in the test process to include the full desktop authorization audit. The test API uses an in-memory email transport. Browser workflows run serially because they share venue fixtures and authentication quotas. Use `npm run test:e2e -- e2e/admin-pricing.spec.js` for the pricing and customer checkout workflows.

Use `npm run test:e2e -- e2e/my-bookings.spec.js` to exercise authenticated server-backed booking pagination, sign-in deep links, status filters, browser history, loading, API and malformed-response recovery, and desktop/mobile booking cards with synthetic customer histories. The customer-auth spec also checks retention of booking-history query parameters through onboarding and token renewal.

Use `npm run test:e2e -- e2e/admin-operations.spec.js` to verify Date Exceptions from the admin editor through public availability and the customer grid. The workflow covers venue and court closures, timed blocks, mixed court durations, rejected short windows and recovery when a selected slot becomes blocked.

For action confirmation checks, run `npm run test:e2e -- admin-courts admin-pricing admin-operations admin-lifecycle admin-desktop-audit dashboard-responsive` with the desktop audit enabled. The court workflow checks the live region, Chromium accessibility tree, duplicate submission, focus restoration, keyboard dismissal and hover timeout. For a spoken check, use a screen reader to save a synthetic court edit or customer profile and listen for one confirmation. Check that an invalid name produces an inline error.

For guide verification, run `npm run test -- --test-name-pattern="guide|topics|screenshot"` and the desktop admin audit. To refresh screenshots, set `ADMIN_GUIDE_CAPTURE=1` alongside `ADMIN_DESKTOP_AUDIT=1` and run the admin lifecycle, desktop audit, operations, pricing and courts specs together on the local development fixture. Review the PNGs in `.next/lifecycle-test-results/guide/` before the next run clears the output. Check role, controls, masks and captions. Convert approved captures to WebP in `src/lib/admin-documentation/images/` and update dimensions, descriptions and any callout positions in `screenshots.js`. Rebuild and verify the protected image responses. Keep raw captures and traces out of version control.

With `ADMIN_DESKTOP_AUDIT=1`, run `npm run test:e2e -- dashboard-responsive` against the same fixture for dashboard navigation, inherited theme, reservation groups, wallet, rewards and profile checks. The shared shell in `src/components/layout/DashboardShell.js` uses Tailwind utilities and the site theme. The suite checks header and sidebar divider alignment, drawer focus and scroll locking, active-link styling and ten widths and saves desktop, tablet and mobile screenshots under `.next/lifecycle-test-results`. Set `DASHBOARD_BROWSER_CHANNEL` to `chrome` or `msedge` for the corresponding installed browser. Run channels serially.

The overview spec covers authorized venue selection, empty analytics and API-error recovery. The operations spec covers cancellation confirmation, credited customer wallet/history, and public availability after cancellation on the same fixture.

### Data & Dependency Direction
The dependency direction is strictly one-way: `app/` (routing/composition) → inner reusable
layers. **Nothing under `components/`, `lib/`, or `hooks/` imports from `@/app/`** (ADR-W009,
enforced by an ESLint `no-restricted-imports` boundary).

- **Reads** flow through the Data Access Layer (`lib/dal/*`) — cacheable async functions that call
  the transport (`lib/dal/httpClient.js`) directly. Public reads (venue config) are cached and tagged
  (`"use cache"` + `cacheTag`); user/time-sensitive reads stay uncached behind `<Suspense>`.
- **Authorization** lives at the DAL boundary (`lib/dal/session.js` `verifySession()`), with
  role/permissions derived from `/users/me`. Pages call `requireRouteAccess()` with the real path.
- **Mutations** are Server Actions in route-independent `lib/actions/*` (auth/profile, booking, review) — each
  validates with a shared Zod schema, authorizes, calls the backend, and revalidates cache tags.
- **Validation** is one shared schema per input (`lib/schemas/*`), reused for client UX and
  authoritative server enforcement.

### Codebase Structure
All frontend source files reside in `web/src/`:
- `app/` — Next.js App Router pages organized by route groups (routing/composition only)
- `components/` — Reusable React components (features, layout, shared, seo)
- `hooks/` — Client-side hooks (`useOverlay`, `useTable`, `useBookingSelection`, `useBookingStatusPoll`)
- `lib/dal/` — Data Access Layer: reads + `httpClient` (transport, refresh-on-401) + `session` (authz)
- `lib/actions/` — Server Actions (mutations only): auth/profile, booking, review; `result.js` (shared typed `ok`/`fail` contract)
- `lib/services/` — Multi-step domain logic (checkout, bookingStatus, reviewStatus)
- `lib/schemas/` — Shared Zod validation schemas
- `lib/` — Domain/utility modules (normalizers, bookingEngine, rbac, auth, cookies, csp, safeNext, mapLinks, utils)
- `config/` — Application configuration (venue, metadata, map)
- `proxy.js` — Optimistic proxy: cookie-presence redirects + proactive token refresh (+ security headers via `next.config`)

### Public Gallery

`/gallery` uses the marketing layout and is linked from the home page and footer. The mixed grid displays two columns on phones and gives the lead photo a larger tile from 768 px. Visitors can filter by photos or videos and browse the filtered collection with Previous and Next in the viewer. The ordered catalog is in [`src/config/gallery.config.js`](src/config/gallery.config.js). The gallery uses responsive Next.js previews. Full photos and native video playback open in a dialog on demand.

To add media, commit the assets under `public/` and register the media type, stable ID, title and root-relative URL in the catalog. Give each photo descriptive alt text. Use a web-ready H.264 MP4 with a poster and a text description. A video can supply a second poster to show two stills in its tile. For meaningful speech or audio, add a WebVTT caption track with its language and label. Add a scoped `images.localPatterns` entry in `next.config.mjs` if a new photo or poster path falls outside the existing allowlist. Publish assets with the normal web build and deployment.

The initial **Venue photo tour** is a silent 12.5-second MP4 made from the existing court and canteen photos in catalog order. Each photo is shown for 2.5 seconds, fitted within a 1280 × 720 frame.

---

## 3. Local Development Quick Start

For the full platform, follow the [root quick start](../README.md#4-local-development-quick-start). The root `npm run setup` installs this package and initializes its environment, and `npm run dev:web` starts the frontend alone. The standalone instructions below remain available.

### 3.1 Initial Setup
1. Enter the web directory:
   ```bash
   cd web/
   npm ci
   ```
2. Copy `.env.example` to `.env.local` if it is absent, or run `npm run env:init` from the repository root to preserve existing local files.

#### Environment configuration

Next.js resolves environment values in this order: injected process variables, `.env.<NODE_ENV>.local`, `.env.local` (skipped in test mode), `.env.<NODE_ENV>`, then `.env`. This project uses the ignored `web/.env.local` for local development and local production build verification. The checked-in `.env.example` documents the supported variables. [Next.js environment resolution](https://nextjs.org/docs/app/guides/environment-variables#environment-variable-load-order).

For deployed staging and production, supply the environment through the deployment platform and use `NODE_ENV=production` for Next.js. Set `API_BASE_URL` for the server-side API connection during build and runtime. Provide `NEXT_PUBLIC_MAPTILER_KEY` at build time because Next.js exposes it in the browser bundle. Backend secrets belong in the separate API service environment.

### 3.2 Running Development Server
Start the dev server (runs on `http://localhost:3000`):
```bash
npm run dev
```

### 3.3 Building for Production
To verify page compilation and create the optimized build:
```bash
npm run build
```
Start the production build server locally:
```bash
npm run start
```

---

## 4. Quality Gates

- **Unit tests** (`node:test`, pure logic — RBAC, schemas, normalizers, booking engine, checkout service, booking-status resolver):
  ```bash
  npm run test
  ```
  Pass Node test flags with `--`, for example `npm test -- --test-name-pattern=normalize`. The shared test launcher discovers the test files and places the flags before those paths.
- **Lint** (ESLint, incl. the `@/app/*` module-boundary rule — ADR-W009):
  ```bash
  npm run lint
  ```
- **Build**:
  ```bash
  npm run build
  ```
- **Public Gallery browser tests** use the production web build and need no API or database. Install Chromium with `npx playwright install chromium`, then run:
  ```bash
  npm run build
  npm run test:e2e -- --config=playwright.public.config.mjs
  ```
  Set `GALLERY_BROWSER_CHANNEL` to `chrome` or `msedge` to use an installed browser. The suite starts the web app at `127.0.0.1:5502` or uses a production build already running there.

---

## 5. Deeper Documentation References

- **UI Screen layouts & Designs**: [docs/product/03-UI-UX-SPECIFICATION.md](../docs/product/03-UI-UX-SPECIFICATION.md)
- **Role Permissions & Rules**: [docs/product/02-BUSINESS-LOGIC.md](../docs/product/02-BUSINESS-LOGIC.md)
- **API Spec Route parameters**: [docs/specs/02-API-SPECIFICATION.md](../docs/specs/02-API-SPECIFICATION.md)
- **Codebase Mappings**: [docs/ai/02-CODEBASE-MAP.md](../docs/ai/02-CODEBASE-MAP.md)
