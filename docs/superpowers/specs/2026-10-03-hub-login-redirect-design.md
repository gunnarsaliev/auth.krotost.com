# Hub Login Redirect, SSO Logout & Shared OTT Store — Design

- **Date:** 2026-10-03
- **Scope:** Central Auth Hub (`auth.krotost.com`) only. The app-one `/callback` and logout changes, and the Resource API (Phase 2), get their own specs in their own repos.
- **Status:** Approved in conversation, awaiting written-spec review.

## Goal

Let a user sign in once at `auth.krotost.com` and be sent back to a client app with a single-use token that the app exchanges server-to-server for the central JWT. Also let a client app log the user out of the hub (Central SSO Logout). Success means the full login → app-one → Resource API flow, and logout, work end to end on the deployed domains.

## Domains

| Role | Origin |
|---|---|
| Central Auth Hub | `https://auth.krotost.com` (also `https://auth-krotost-com.vercel.app`) |
| Client app (app-one) | `https://app-one-eta-three.vercel.app` |
| Resource API (api-app-one) | `https://api-app-one-tau.vercel.app` |

## Flows

### Login without a hub session

1. Browser opens `GET /login?redirect=R`, where R is for example `https://app-one-eta-three.vercel.app/callback`.
2. The page validates R with `isAllowedRedirect`. If invalid, it shows an error and no form.
3. The form posts `email`, `password` and `redirect` (hidden field) to a server action.
4. The action re-validates R (the hidden field is untrusted).
5. The action calls `payload.login({ collection: 'users', data: { email, password } })`. Payload's built-in lockout (`maxLoginAttempts`) applies.
6. The action sets the `payload-token` cookie (HttpOnly, Secure in production, SameSite=Lax, Path=/) using Payload's cookie helpers so its name and expiry match Payload's own.
7. The action calls `issueRedirect(user, R)`:
   - `signCentralToken({ id, email, roles })` (HS256, issuer `auth.krotost.com`, 7200s)
   - `createOtt({ userId, centralJwt })` stores `ott:<token>` in Redis with a 60s expiry
   - returns R with `token=ott_xxx` set via `URL.searchParams` (existing query parameters are kept)
8. The action calls `redirect()` to that URL.

### Login with an existing hub session (SSO)

`/login?redirect=R` validates R, calls `payload.auth({ headers })`, and if a user is returned it calls `issueRedirect(user, R)` and redirects without showing the form.

### Login without a `redirect` parameter

The form works normally; after login the user is redirected to `/`. No token is issued.

### Exchange

Unchanged contract: `POST /api/auth/exchange` with `{ token }` returns `{ success: true, token: <central JWT> }`, or `400 { success: false, error: 'Invalid or expired exchange token' }`. The only change is that it awaits the now-async `consumeOtt`.

### Logout

`GET /logout?redirect=R`:

1. If a hub session exists, end it with Payload's `logoutOperation`. With `useSessions` on (the default in Payload 3.90.1) this removes the session from `user.sessions`, so the old cookie stops working.
2. Expire the `payload-token` cookie.
3. Redirect to R if `isAllowedRedirect(R)`, otherwise to `/login`.

Logout runs even when there is no session (it just clears the cookie and redirects).

## Components

| Unit | Responsibility | Depends on |
|---|---|---|
| `src/utilities/ottStore.ts` (changed) | `createOtt(payload): Promise<string>` and `consumeOtt(token): Promise<OttPayload \| null>`. Upstash backend: `set('ott:<token>', payload, { ex: 60 })` and `getdel('ott:<token>')`. In-memory backend when Redis env vars are absent and `NODE_ENV !== 'production'`. Throws when they are absent in production. | `@upstash/redis` |
| `src/utilities/redirects.ts` (new) | `isAllowedRedirect(value: unknown): value is string`. Parses with `new URL()`, requires an absolute `http:`/`https:` URL with no username or password, and requires `url.origin` to be exactly one of `getAllowedOrigins()`. | `allowedOrigins.ts` |
| `src/utilities/issueRedirect.ts` (new) | `issueRedirect(user, redirect): Promise<string>` — signs the JWT, creates the OTT, returns the redirect URL with `token` set. | `jwt.ts`, `ottStore.ts` |
| `src/app/(frontend)/login/page.tsx` (new) | Validates `redirect`, does the SSO short-circuit, otherwise renders the form. | `redirects.ts`, `issueRedirect.ts`, Payload |
| `src/app/(frontend)/login/actions.ts` (new) | Server action for the form. | `redirects.ts`, `issueRedirect.ts`, Payload |
| `src/app/(frontend)/logout/route.ts` (new) | `GET` handler for logout. | `redirects.ts`, Payload |
| `src/endpoints/exchange.ts` (changed) | `await consumeOtt(...)`; returns 500 when the store is unavailable. | `ottStore.ts` |

## Configuration

| Variable | Change |
|---|---|
| `ALLOWED_ORIGINS` | Add `https://app-one-eta-three.vercel.app`. This list is used for CORS, CSRF and the redirect allowlist. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) | New. Created by the Upstash Redis integration from the Vercel Marketplace; read with `Redis.fromEnv()`. |

Also update `.env.example` and `TECH_SPECS.md`.

## Error handling

| Case | Behaviour |
|---|---|
| Wrong email or password | Form re-renders with "Invalid email or password" (no user enumeration) |
| Account locked by Payload | Same generic message |
| Missing `redirect` | Login works; lands on `/` |
| Disallowed or malformed `redirect` on login | Error message, no form, no token issued |
| Disallowed or malformed `redirect` on logout | Logout still happens; redirects to `/login` |
| Redis unreachable during login | "Sign-in is temporarily unavailable, please try again". The hub session is kept, so a retry goes through SSO. |
| Redis unreachable during exchange | `500 { success: false, error: 'Exchange unavailable' }` |
| Redis env vars missing in production | Throws on first use; no silent in-memory fallback |

## Security notes

- **Open redirects:** blocked by exact origin matching against `ALLOWED_ORIGINS`. Prefix or substring matching is not used, so look-alike hosts and `user@host` URLs are rejected.
- **Single use:** `GETDEL` reads and deletes atomically, so a token cannot be exchanged twice even under concurrent requests.
- **Logout via GET:** any site can trigger it. This is the normal trade-off for browser-redirect single sign-out and only logs the user out.
- **Stateless central JWT:** a JWT already handed to a client app stays valid for up to 2 hours after hub logout. App-one clears its own `central_jwt` cookie on logout; the Resource API will accept a still-unexpired JWT. Revocation is out of scope.

## Testing

Tests are written before each unit (TDD).

- **`redirects.ts` (unit):**
  - accepts an exact allowed origin, with any path and query
  - rejects `https://app-one-eta-three.vercel.app.evil.com`, `https://app-one-eta-three.vercel.app@evil.com`, `//evil.com`, `javascript:` URLs, an `http` URL when only the `https` origin is allowed, relative paths, malformed strings, empty and non-string values
- **`ottStore.ts`:**
  - existing tests run against the in-memory backend (made async)
  - Upstash backend with a mocked client: `set` is called with `{ ex: 60 }`, consumption uses `getdel`
  - throws in production when Redis env vars are missing
- **`issueRedirect.ts`:** `token` is added, existing query parameters are kept, the JWT decodes to `{ id, email, roles }` with issuer `auth.krotost.com`, and the token can be consumed exactly once.
- **Login and logout (integration, seeded user):**
  - correct credentials produce a redirect to R with a valid OTT
  - wrong credentials produce the generic error and no token
  - a disallowed redirect is rejected
  - an existing session takes the SSO path
  - logout removes the session from `user.sessions`, expires the cookie, and validates the redirect
- **End to end (Playwright):** sign in through `/login?redirect=…`, capture the redirect location, call `POST /api/auth/exchange`, verify the JWT; a second exchange of the same token returns 400.
- **Deployed check:** after Upstash is provisioned, sign in on `auth.krotost.com` and confirm the redirect reaches app-one with a token that exchanges successfully.

## Out of scope

- app-one's `/callback`, `central_jwt` cookie and logout route changes
- The Resource API (Phase 2: disabling local auth, `centralJwtStrategy`, Shadow Users)
- Sign-up, password reset, email verification and login page branding
- Revoking already-issued central JWTs
