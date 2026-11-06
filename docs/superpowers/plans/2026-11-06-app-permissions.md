# App Permissions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Krotost account works across apps: the hub asks permission the first time a person uses an app, remembers the answer, and gives each app only what was approved, in an RS256-signed token.

**Architecture:** Two new Payload collections record registered apps and per-person permissions. One gate function is the only route to a token, used by login, sign-up and a new `/authorize` page. Tokens carry `aud` and `scope`, signed with a private key the hub alone holds.

**Tech Stack:** Payload 3.90 on Next.js (hub), Next.js 16 (`app-one`), Postgres, `jsonwebtoken`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-06-app-permissions-design.md`

## Global Constraints

- Work on branch `feat/signup-and-app-permissions` in both `auth` and `app-one`. Don't push.
- Never connect to the `.env.local` database. In `auth`, run the hub only with `pnpm dev:test` (Task 1), never plain `pnpm dev`.
- Don't run anything against production. Task 9 stops at the rehearsal, and the real migration is the owner's separate decision.
- Never log, print or commit `CENTRAL_AUTH_PRIVATE_KEY`.
- Scopes are exactly `email` and `username`. `email` is mandatory on every app.
- Permission is all-or-nothing. Don't add Google, a permissions review screen, key rotation, or OAuth/OIDC.
- Copy, verbatim:
  - Duplicate email: `You already have a Krotost account. Log in to use it with <app name>.`
  - app-one denial: `You didn't give app-one permission, so you haven't been signed in. You can try again any time.`
  - Invalid link, unchanged: `This sign-in link is not valid.`
  - Signing failure, unchanged: `Sign-in is temporarily unavailable, please try again.`
- Run `pnpm -s exec tsc --noEmit` before every commit. `pnpm lint` in `auth` is already broken (missing `@eslint/eslintrc`), so don't fix it here.

## Review Focus

1. Allow clicked after the hub session expired: goes to login with the way back kept, not an error page. (Task 6)
2. An app asks for less than was approved: the token carries only what the app currently asks for, not everything ever approved. (Task 4)
3. An account with no username at an app asking for `username`: permission works, and the token omits `username`. (Task 4)
4. Account created but recording permission fails: the person isn't told sign-up failed, and goes to `/authorize`. (Task 5)
5. `/callback` receives both `error=access_denied` and a token: treated as denied, with no exchange attempted. (Task 7)

---

### Task 1: Safe local dev command

**Files:**
- Create: `scripts/devTestEnv.mjs`, `scripts/dev-test.mjs`
- Modify: `package.json`
- Test: `tests/int/devTestEnv.int.spec.ts`

**Interfaces:**
- Produces: `pnpm dev:test`, and `isSameDatabase(a: string, b: string): boolean` from `scripts/devTestEnv.mjs`.

- [ ] **Step 1: Write the failing test** `isSameDatabase`: same host and path with different passwords is `true`; a different host is `false`; a different database name is `false`; an unparseable value returns `true`, so the script fails closed.
- [ ] **Step 2: Run it:** `pnpm -s exec vitest run --config ./vitest.config.mts tests/int/devTestEnv.int.spec.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `isSameDatabase` compares hostname and pathname. `dev-test.mjs` parses `.env.test` and `.env.local` with `dotenv`, exits 1 with `Refusing to start: .env.test points at the .env.local database` if they match or `.env.test` is missing `DATABASE_URL`, then spawns `pnpm dev` with `.env.test` values, `SERVER_URL=http://localhost:3000`, `PORT=3000`, and all of `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `KV_REST_API_READ_ONLY_TOKEN`, `KV_URL`, `REDIS_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` set empty. Forward SIGINT and SIGTERM. Add the script `"dev:test": "node scripts/dev-test.mjs"`.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Run `pnpm dev:test`.** `curl -s localhost:3000/api/auth/exchange -X POST -H 'content-type: application/json' -d '{"token":"ott_bad"}'` returns status 400, which proves the in-memory store is in use. Check with `lsof -a -p <pid> -iTCP -sTCP:ESTABLISHED` that no connection goes to a `.env.local` address (`dig` the host). Stop the server.
- [ ] **Step 6: Commit:** `feat: add dev:test command that cannot reach the .env.local database`

### Task 2: RS256 signing and public key

**Files:**
- Modify: `src/utilities/jwt.ts`, `tests/int/jwt.int.spec.ts`, `tests/helpers/testEnv.ts`, `playwright.config.ts`, `.env.example`, and each spec stubbing `CENTRAL_AUTH_SECRET` (`exchange`, `issueRedirect`, `loginAction`, `signupAction`)
- Create: `src/app/.well-known/jwks.json/route.ts`, `scripts/generate-keys.mjs`
- Test: `tests/int/jwt.int.spec.ts`, `tests/int/jwks.int.spec.ts`

**Interfaces:**
- Produces, from `src/utilities/jwt.ts`: `signCentralToken` and `verifyCentralToken(token: string, options?: { audience?: string })` with the same behaviour as today, plus `getPublicJwks(): { keys: JsonWebKey[] }`.
- `CENTRAL_AUTH_PRIVATE_KEY` holds a **base64-encoded** PKCS8 PEM, so it fits on one line in env files.

- [ ] **Step 1: Write failing tests.**
  - Round trip: a signed token verifies, and its header has `alg: 'RS256'` and a `kid` equal to the `kid` in `getPublicJwks()`.
  - Rejected: an HS256 token signed with the public key's PEM as the secret returns `null`; so does a token from another key.
  - The JWKS key has `kty: 'RSA'`, `alg: 'RS256'`, `use: 'sig'`, and none of the private fields `d`, `p`, `q`.
  - `GET` on the route returns 200 with that body.
  - A missing key makes `signCentralToken` throw, and the error message doesn't contain key material.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `kid` is the base64url SHA-256 of the public key's SPKI DER. Pin `algorithms: ['RS256']` on verify. `generate-keys.mjs` prints `CENTRAL_AUTH_PRIVATE_KEY=<base64>` to stdout using `crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })`. `loadTestEnv` generates an in-memory key when none is set; `playwright.config.ts` passes it to the web server in place of `CENTRAL_AUTH_SECRET`. Remove `CENTRAL_AUTH_SECRET` everywhere and update `.env.example`.
- [ ] **Step 4: Run `pnpm -s test:int`.** Expected: all pass.
- [ ] **Step 5: Commit:** `feat: sign central tokens with RS256 and publish the public key`

The owner must run `node scripts/generate-keys.mjs >> .env.test` before using `dev:test`. Tell them; don't append it yourself unless asked.

### Task 3: `apps` and `app-permissions` collections

**Files:**
- Create: `src/collections/Apps.ts`, `src/collections/AppPermissions.ts`, `src/utilities/apps.ts`, `scripts/seed-apps.ts`
- Modify: `src/payload.config.ts`, `src/collections/Users.ts`, `src/utilities/redirects.ts`, `src/payload-types.ts`, `package.json`
- Test: `tests/int/appsCollections.int.spec.ts`, `tests/int/apps.int.spec.ts`

**Interfaces:**
- Produces, from `src/utilities/apps.ts`: `findAppForRedirect(payload: Payload, redirect: unknown): Promise<App | null>`.
- Produces, from `src/utilities/redirects.ts`: `redirectOrigin(value: unknown): string | null`, the protocol and credential checks now inside `isAllowedRedirect`, which keeps its behaviour and uses this.
- Collection slugs `apps` and `app-permissions`, fields as in the spec's Data model.

- [ ] **Step 1: Write failing tests** against the real test database, using a unique email and slug domain per spec and cleaning up only those.
  - An app without `email` in `scopes` is rejected.
  - An origin already used by another app is rejected; so is one with a path, like `https://a.test/x`. Duplicate `slug` is rejected.
  - A second `app-permissions` row for the same user and app throws.
  - Regular user, via `overrideAccess: false`: can't read, create, update or delete in either collection. Admin: can read `app-permissions` and manage `apps`.
  - Deleting a user or an app removes their permission rows.
  - `findAppForRedirect`: exact origin returns the app; `https://a.test.evil.com/x`, `https://user@a.test/x`, a `javascript:` URL, and an unregistered origin return `null`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `AppPermissions` uses collection-level `indexes: [{ fields: ['user', 'app'], unique: true }]`, and `create`/`update` access `() => false`. Row removal uses `beforeDelete` hooks on `users` and `apps`, passing `req`. `seed-apps.ts`, run via `payload run` and added as `pnpm seed:apps`, upserts app-one with origin `http://localhost:3001`, slug `app-one`, name `app-one`, scopes `email` and `username`, and must refuse to run if `isSameDatabase` matches `.env.local`. Regenerate types.
- [ ] **Step 4: Run `pnpm -s test:int`.** Expected: all pass.
- [ ] **Step 5: Commit:** `feat: add registered apps and per-person permissions`

### Task 4: The gate and scoped token claims

**Files:**
- Create: `src/utilities/appGate.ts`
- Modify: `src/utilities/jwt.ts`, `src/utilities/issueRedirect.ts`
- Test: `tests/int/appGate.int.spec.ts`, `tests/int/jwt.int.spec.ts`, `tests/int/issueRedirect.int.spec.ts`

**Interfaces:**
- Consumes: `findAppForRedirect`.
- Produces, from `src/utilities/appGate.ts`:
  - `resolveAppRedirect(payload: Payload, user: User, redirect: string): Promise<string>`: the URL to send the person to. Throws `InvalidAppRedirectError` for an unregistered origin.
  - `grantPermission(payload: Payload, user: User, app: App): Promise<void>`: upserts the row with the app's current scopes, and treats a unique violation as success.
- `signCentralToken({ id, aud, scopes, email?, username? })`: claims `id`, `aud`, `scope` (space-separated), `email`, `username`, `iss`, `iat`, `exp`. No `roles`. Omit `email` and `username` when not in `scopes` or empty.
- `issueRedirect(user, app, redirect)`.

- [ ] **Step 1: Write failing tests.**
  - Permission covering the app's scopes: returns the redirect with `token=ott_…`, and existing query parameters are kept.
  - No permission: returns `/authorize?redirect=<encoded R>`, and no token was created.
  - Permission for `email` only while the app asks for `email username`: returns `/authorize`.
  - Unregistered origin: throws `InvalidAppRedirectError`.
  - Token: `aud` is the app's slug, `scope` is `email username`, and it has no `roles`.
  - **Review Focus 2:** approved `email username`, app now asks for only `email`: token has `scope: 'email'` and no `username`.
  - **Review Focus 3:** user with no username: token has no `username` claim.
  - `grantPermission` twice leaves one row with the latest scopes.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The token's scopes are the app's current `scopes`, once the permission row is confirmed to cover them. This narrows the spec's "stored scopes" wording so that Review Focus 2 holds. Email and username are read from the `user` passed in. Add the optional audience check to `verifyCentralToken`.
- [ ] **Step 4: Run these specs.** Expected: PASS. `loginAction`, `signupAction` and the login page may not compile until Task 5, so don't run the whole suite until then.
- [ ] **Step 5: Commit:** `feat: add the single permission gate and scoped token claims`

### Task 5: Route login and sign-up through the gate

**Files:**
- Modify: `src/app/(frontend)/login/page.tsx`, `login/actions.ts`, `login/LoginForm.tsx`, `signup/page.tsx`, `signup/actions.ts`, `signup/SignupForm.tsx`, `signup/messages.ts`
- Test: `tests/int/loginAction.int.spec.ts`, `tests/int/signupAction.int.spec.ts`, `tests/int/gateCoverage.int.spec.ts`

**Interfaces:**
- Consumes: `resolveAppRedirect`, `grantPermission`, `findAppForRedirect`, `InvalidAppRedirectError`.
- Forms gain an optional `appName?: string` prop.

- [ ] **Step 1: Write failing tests.**
  - Login action with a registered app and no permission: redirects to `/authorize?redirect=…`.
  - Login action with permission: redirects with a token.
  - Unregistered redirect on `/login`, `/signup` and both actions: `This sign-in link is not valid.`, and no account is created.
  - Sign-up action: records the permission, then redirects with a token and no `/authorize` step.
  - Duplicate email with an app: the verbatim copy, plus state that lets the form link to `/login?redirect=<R>`. No redirect present: the existing generic message.
  - **Review Focus 4:** `grantPermission` throwing after account creation: redirects to `/authorize?redirect=…`, not an error.
  - `gateCoverage`: fail if any file under `src/app` imports `issueRedirect` directly. Run it from the filesystem, so a new path can't quietly skip the gate.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Replace every `isAllowedRedirect` and `issueRedirect` call in these files with the gate, leaving `/logout` alone. Forms show `Log in to <app name>` and `Create your account for <app name>` when `appName` is set, and today's titles otherwise. Gate errors other than the invalid-link error keep showing the existing unavailable message.
- [ ] **Step 4: Run `pnpm -s test:int`.** Expected: all pass.
- [ ] **Step 5: Commit:** `feat: route login and sign-up through the permission gate`

### Task 6: `/authorize` page

**Files:**
- Create: `src/app/(frontend)/authorize/page.tsx`, `authorize/AuthorizeForm.tsx`, `authorize/actions.ts`
- Test: `tests/int/authorizeAction.int.spec.ts`

**Interfaces:**
- Consumes: `resolveAppRedirect`, `grantPermission`, `findAppForRedirect`.
- Produces: `allowAction` and `denyAction`, form-action server actions reading only the `redirect` field.

- [ ] **Step 1: Write failing tests.**
  - Page behaviour per the spec's "`/authorize` page" section: no session goes to login; invalid redirect shows the error with no buttons; permission on record passes straight through the gate.
  - Allow: records the permission and redirects with a token.
  - Allow with extra `user`, `userId` or `scopes` form fields: they're ignored. The row belongs to the session user and has the app's scopes.
  - Allow submitted twice: one row, and both redirect successfully.
  - Don't allow: no row, and redirects to R with `error=access_denied` and no `token`, keeping R's existing query parameters.
  - **Review Focus 1:** Allow with no session: redirects to `/login?redirect=<R>`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Use the existing `.login` and `.login-form` styles. Scope labels are `email` → `Email address`, `username` → `Username`. Get the user with `payload.auth({ headers })` inside each action.
- [ ] **Step 4: Run `pnpm -s test:int`.** Expected: all pass.
- [ ] **Step 5: Commit:** `feat: add the permission screen`

### Task 7: `app-one` changes

Work in `~/Documents/Krotost/app-one`.

**Files:**
- Modify: `app/callback/route.ts`, `app/login/page.tsx`

**Interfaces:**
- Consumes: the hub redirecting to `/callback?error=access_denied`.

`app-one` has no test runner, and adding one isn't in scope. Task 8 proves this in a browser, including Review Focus 5.

- [ ] **Step 1: Implement `/callback`.** Check `error=access_denied` first, before reading `token`, and redirect to `/login?denied=1`, clearing the return-to cookie. No exchange request is made even if a token is also present.
- [ ] **Step 2: Implement `/login`.** Buttons read **Log in** and **Create account**. With `denied=1` exactly, show the verbatim denial copy, and never echo the parameter's value. Keep or reword the "You'll be sent to…" line as reads best.
- [ ] **Step 3: Run `pnpm -s exec tsc --noEmit && pnpm -s lint`.** Expected: clean.
- [ ] **Step 4: Commit:** `feat: handle a denied permission and rename login button`

### Task 8: End-to-end coverage

**Files:**
- Modify: `tests/e2e/ssoLogin.e2e.spec.ts`, `tests/helpers/seedUser.ts`, `playwright.config.ts`
- Create: `tests/e2e/appPermissions.e2e.spec.ts`, `tests/helpers/stubApp.ts`, `tests/helpers/seedApp.ts`

**Interfaces:**
- Produces: `startStubApp(port: number): Promise<{ origin: string; requests: string[]; stop(): Promise<void> }>`, a small `http` server answering 200, and `seedApp({ slug, origins, scopes })`, which removes its row after the test.

- [ ] **Step 1: Set `workers: 1` in `playwright.config.ts`.** The specs share a user, per the spec's Risks.
- [ ] **Step 2: Fix `ssoLogin.e2e.spec.ts`.** Replace the `page.route` stub of the deployed `app-one` with `startStubApp` on port 3999 and a seeded app, because Playwright's route handlers don't catch redirect targets. This also stops the spec sending tokens to the deployed app. Assert that `exchange` returns a token with `aud` set and no `roles`, and that the stub's `requests` saw `/callback`. Grant permission through the `/authorize` screen in the flow.
- [ ] **Step 3: Write `appPermissions.e2e.spec.ts`** with two stub apps:
  - Register from app A: returns with a token and no permission screen.
  - Go to app B with the same account: permission screen names B and lists both scopes; Allow returns with a token.
  - Go to B again: no permission screen.
  - Don't allow on a fresh app C: returns with `error=access_denied`, and it asks again on the next visit.
  - Register on B with an existing email: the copy names B, the link leads to login, and login leads to the permission screen.
- [ ] **Step 4: Run `CI= pnpm -s test:e2e --reporter=list`.** Expected: all pass, including the admin spec.
- [ ] **Step 5: Drive real `app-one` in a browser.** Run `pnpm seed:apps`, `pnpm dev:test`, and in `app-one`, `AUTH_URL=http://localhost:3000 pnpm dev -p 3001`. With headless Playwright:
  - Register via **Create account**: dashboard loads.
  - Sign out, then **Log in**: returns to the dashboard with no permission screen.
  - **Review Focus 5:** open `/callback?error=access_denied&token=ott_x`: lands on `/login?denied=1` showing the denial copy, and the hub log shows no `/api/auth/exchange` request from it.
  - Delete the created account afterwards, and only that account.
- [ ] **Step 6: Commit:** `test: cover app permissions end to end and stop e2e calling the deployed app`

### Task 9: Migrations and rehearsal

**Files:**
- Create: `src/migrations/*_baseline.*`, `src/migrations/*_app_permissions.*`, `src/migrations/index.ts`

**Interfaces:**
- Produces: `pnpm payload migrate` brings a database in the `.env.local` database's state to this branch's schema, and creates a fresh database from nothing.

- [ ] **Step 1: Generate `baseline`.** With `dev:test`-style environment (`.env.test` values only), temporarily remove the `username` field and the two new collections from config, run `pnpm payload migrate:create baseline`, then restore the config. Check `git diff src/collections src/payload.config.ts` is empty afterwards.
- [ ] **Step 2: Make `baseline` safe.** Its `up` returns immediately when `to_regclass('public.users')` is not null, and otherwise creates everything.
- [ ] **Step 3: Generate `app_permissions`:** `pnpm payload migrate:create app_permissions`. It must contain only the `username` column and index, the two new tables, and related additions. Inspect it: anything dropping or altering existing tables stops this task. In `up`, also insert the app-one row: name and slug `app-one`, origin `https://app-one-eta-three.vercel.app`, scopes `email` and `username`.
- [ ] **Step 4: Test on an empty local Postgres.** Create a throwaway database, run `pnpm payload migrate` with `DATABASE_URL` pointing at it, then `pnpm -s test:int` against it. Expected: migrations apply and tests pass.
- [ ] **Step 5: Ask the owner for two approvals, then stop until they answer.**
  - Reading the `.env.local` database's schema again, read-only, to compare with `baseline`.
  - A Neon branch of that database. The owner creates it and supplies its URL, or explicitly approves creating it.
- [ ] **Step 6: Compare and rehearse on the branch only.** Resolve any schema differences by editing `baseline`. Run `pnpm payload migrate` interactively on the branch, record what the `dev` row prompt does, confirm that `username`, both tables and the app-one row exist, and confirm login works with a hub pointed at the branch. Verify the branch's hostname differs from `.env.local`'s before running.
- [ ] **Step 7: Add the rehearsal's findings to the spec's Rollout section.** Commit: `feat: add baseline and app permissions migrations`

**Stop here.** Migrating the real database and deploying need the owner's separate approval, and the admin check in the spec's Risks must be done first.

### Task 10: Final verification

- [ ] **Step 1: Run the whole suite** in `auth`: `pnpm -s exec tsc --noEmit && pnpm -s test:int && CI= pnpm -s test:e2e --reporter=list`, and in `app-one`: `pnpm -s exec tsc --noEmit && pnpm -s lint`. Report any failure by name.
- [ ] **Step 2: Walk the spec's Goals and Anti-goals** one by one, and name the test or browser step that proves each. Fix any gap with a new test and a commit.
- [ ] **Step 3: Confirm** `grep -rn 'CENTRAL_AUTH_SECRET' src tests scripts .env.example playwright.config.ts` is empty and that `git log` on both branches contains no key material.
