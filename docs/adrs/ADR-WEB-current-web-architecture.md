# Web architecture decisions

The identifiers below record the decisions that apply to the current JavaScript Next.js application. Outstanding product work is tracked in the [implementation audit](../audits/01-DOCUMENTED-FEATURE-IMPLEMENTATION-AUDIT.md) and [Future Work](../product/04-FUTURE-WORK.md).

## ADR-W001 — Data access

Dashboard reads use server-only data access modules. The account overview has bounded previews. Filtered collections carry matching pagination totals, and booking summaries include the pending reward reference. Wallet balance reads are independent of ledger pages.

Reads use domain DAL modules in `web/src/lib/dal` with the shared HTTP transport. Server Actions handle mutations and service modules orchestrate multi-step business UI flows. Server Components read the DAL; Client Components interact through the appropriate actions.

## ADR-W002 — Authorization

The shared dashboard shell derives navigation from the authenticated area, launch settings and effective permissions. The API checks ownership or venue permissions independently of link visibility.

The DAL verifies the session against `/users/me`, using API-provided permissions and venue assignments. Protected routes are checked against their actual paths, unmapped paths fail closed, and owner-scoped resources enforce ownership. The backend and transaction-level venue authorization are authoritative. The proxy provides optimistic navigation hints and proactive refresh. SSR and 401 recovery share the refresh exchange and cookie security policy while retaining their own request execution and persistence contexts.

## ADR-W003 — Input validation

Client and Server Actions share Zod schemas in `web/src/lib/schemas`. Backend Joi validation and domain invariants remain authoritative. Typed errors and action results drive error states.

## ADR-W004 — Caching

Use per-read caching for public slow-changing data and tagged invalidation for current cached resources. Availability, session, personal bookings, wallet and other time-sensitive or private data are uncached. React request caching removes duplicate session reads.

The public Gallery prerenders a repository-managed catalog and serves media from the web application's `public/` directory. The browser requests the selected video when its viewer opens.

## ADR-W005 — Forms and checkout

Use React 19 form actions where appropriate. Booking selection is interval-based and checkout orchestration preserves the hold, waiver and payment flow. Keep genuine interactive components and existing product UX. The authoritative quote and final transactions remain server-controlled.

The root layout mounts one client-side `ToastProvider` for short action confirmations in admin workflows and on customer profile saves. Call `useToast()` in the component, start a confirmation attempt at submission and invoke its returned callback once after the action succeeds. A newer submission from the same component supersedes its previous attempt. Changing workflows or selecting another customer clears the message and invalidates pending confirmations. The persistent polite, atomic live region survives editor closure and list refresh. The separate visual toast hides while a modal is open. Its six-second timer preserves the remaining time while hovered, focused or in a hidden tab.

Use inline field errors and `FormAlert` for validation, recovery, revision conflicts, OTP feedback, payment outcomes and instructions. Keep delivery information in context. The operator's settings confirmation describes a saved preference. ADR-011 governs outbound delivery.

## ADR-W006 — Browser security

Use the centralized static CSP with SRI, HSTS and other existing security headers. Preserve HttpOnly, Secure policy, SameSite controls and safe redirect validation. The privileged admin marker uses strict SameSite. The frontend API origin is configured by `API_BASE_URL`.

## ADR-W007 — JavaScript and type checking

The current product remains JavaScript with JSDoc documentation. Optional `checkJs` and CI type checks are deferred with the rest of the web tooling work.

## ADR-W008 — Testing

Current tests use the native Node.js runner and Playwright. Component test expansion, CI, and additional performance instrumentation remain deferred. Backend database tests use the initialized local database configured in `server/.env.local`. The Playwright runner uses that connection to create a fresh, migrated and seeded database for each browser run and removes it on exit.

## ADR-W009 — Module boundaries

The `app/` layer consumes reusable modules. Reusable components, hooks and library code must not import routes or actions from `app/`. Actions live in domain-specific `lib/actions` modules, enforced through the existing ESLint module boundary.

## Deferred web responsibilities

Multi-venue operations, landing reviews/moderation UI, and additional development tooling remain in the product audit. Existing static marketing and map information is scoped to the launch venue; live venue identity and operational data, including overview metrics, come from the API.
