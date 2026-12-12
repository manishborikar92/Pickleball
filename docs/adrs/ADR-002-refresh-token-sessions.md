# ADR-002: Add Refresh Token Rotation and Server-Side Sessions From Day One

## Status

Accepted

## Context

Earlier launch documentation used a 24-hour access token with client-side logout and deferred revocation. The updated requirement supersedes that approach and requires refresh tokens, session management, refresh-token rotation, current-device logout, all-device logout, and session revocation before launch.

## Decision

Use short-lived JWT access tokens plus opaque refresh tokens stored in HTTP-only cookies. Store refresh-token hashes and auth-session records in PostgreSQL. Rotate refresh tokens on every refresh request. Revoke the active session on logout and all user sessions on logout-all. Treat reuse of a revoked refresh token as a compromised session and revoke the full session. To handle legitimate concurrent requests (such as SSR parallel data fetching or rapid navigation loads), implement a 10-second temporal grace window. Within 10 seconds of a normal token rotation, a request with the old revoked token will be granted a new access token (skipping refresh token rotation and cookie write), provided the parent session remains active.

## Alternatives Considered

| Alternative | Tradeoff |
|---|---|
| 24-hour access token only | Simpler, but no revocation or session visibility |
| JWT refresh tokens | Easier to verify statelessly, but harder to revoke and rotate safely |
| Opaque refresh tokens with DB sessions | More database work, but supports rotation, revocation, audit, and device sessions |

## Consequences

[ADR-013](ADR-013-admin-account-lifecycle.md) adds session authentication method, current credential checks, and transactional revocation on password mutation. Both normal and grace refresh require an active, unexpired parent session.

The API specification and business-logic docs must be updated to replace the old token lifecycle. Frontend route guards must hydrate auth state from backend-backed sessions, not demo cookies. Session tables become part of the launch schema.
