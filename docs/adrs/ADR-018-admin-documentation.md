# ADR-018 — Protected administrator documentation

**Status** — Approved on 2026-12-28

## Context

Operators need instructions and screenshots for the controls available at their venue. The role shown in the header can summarize assignments across venues. The guide must follow the same access rules as the operating screens, including when a user opens an image directly.

## Decision

- Place Documentation under Administration in the existing dashboard shell. Use `/admin/documentation` with a stable topic query parameter. Keep sign-in, activation, recovery and required password change instructions inside this protected guide.
- Check the actual page path through the session DAL. Resolve launch operations against the launch assignment. Use the People assignments for customer and account guidance and the authorized overview assignments for reporting. Apply the dashboard’s page and tab checks before checking additional action permissions or role requirements.
- Keep the catalog, articles and image registry in the web package. Pass only authorized topic metadata to local search. A missing or restricted topic shows the same unavailable state. The guide links to the operating screen, where the API still checks the target resource and current authority.
- Serve reviewed screenshots through the authenticated Next.js image handler. Check the same topic and image eligibility on each request. Use private, uncached responses, fixed image identifiers and build tracing for the WebP files. Keep screenshots outside public assets and use the existing CSP.
- Use Playwright with synthetic data and test transports to capture current controls. Review each image for permissions, sensitive information and legibility before adding it to the registry.

## Consequences

Content ships with the web release. Changes to a panel, permission, label or workflow require reviewing the related guide and captures. The existing session and venue reads support the guide without a new Express contract or database model. The operator guide depends on an active admin password session. A user who cannot sign in can still use the existing recovery screens.
