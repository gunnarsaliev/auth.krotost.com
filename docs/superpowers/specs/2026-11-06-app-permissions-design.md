# App Permissions (Consent) — Design

- **Date:** 2026-11-06
- **Scope:** Central Auth Hub (`auth`) plus the small matching changes in `app-one`. Assumes the sign-up work and the `ottStore` fix currently uncommitted in `auth` and `app-one`.
- **Status:** Approved by owner 2026-11-06; not yet built.

Items marked **(owner)** were decided by the project owner. Items marked **(designer's call)** were proposed by the designer and accepted in review as a whole; they can still be challenged.

## Intent

One Krotost account should work across every Krotost app. Someone who registered on app-one and later arrives at app-two should not register again. Instead they log in with the account they already have and give app-two permission to use their account information, like a "Sign in with Google" screen. **(owner)**

Today any app on the allowed list signs a person straight in and receives their email and roles, with no question asked. There is no record of which apps a person uses. Once there is more than one app, that is the gap: people can't see or decide what each app gets.

## Goals

1. Passwords are only ever typed on the hub, never on an app's own page. **(owner)**
2. The first time a person uses an app, the hub asks permission, listing what the app wants, with **Allow** and **Don't allow**. **(owner)**
3. The answer is remembered per person per app, so they are asked once. (designer's call)
4. An app receives only what was approved. (designer's call)
5. Registering with an email that already has an account tells the person so and asks them to log in with it, then they give that app permission. **(owner)**
6. Hub login and sign-up forms show which app the person is signing in to. (designer's call)

## Non-goals

- **Google login.** The owner wants it, but it ships as its own project after this one, because it needs a Google developer setup and can ship separately. (designer's call) Do not add Google buttons or code here.
- A screen for people to review or withdraw permissions they gave.
- Choosing individual permissions. The screen is all-or-nothing: **Allow** grants everything listed. (designer's call)
- Key rotation tooling.
- Full OAuth 2.0 / OpenID Connect, app client secrets, or third-party developer apps. Every app here is ours. (designer's call)
- Email verification, password reset and rate limiting. These are a separate piece of work.
- Verifying tokens in `api-app-one`. That is existing, separate Phase 2 work, but see "Token claims" for what it must check when built.

## Anti-goals

This would be a failure even if the screens work:

- **Any route to a token that skips the permission check.** Login, the already-signed-in path, sign-up and the permission screen must all go through one gate.
- An app receiving information the person didn't approve.
- People being asked the same question on every visit.
- Locking out existing app-one users or breaking the current login flow when this deploys.

## How it works for the person

### New to the app, already has a Krotost account

1. On app-two they click **Log in**, which goes to the hub's login form, showing app-two's name.
2. They log in, or are already signed in to the hub.
3. The hub sees no recorded permission for app-two and shows the permission screen at `/authorize`.
4. **Allow** records the permission and returns them to app-two signed in.
5. **Don't allow** returns them to app-two signed out, with a short message. Nothing is recorded and nothing is shared, so they are asked again next time. (designer's call)

### Coming back

Permission is on record, so there is no screen. If they are signed in to the hub they go straight back to the app.

### Registering from the app

1. **Create account** goes to the hub's sign-up form, showing the app's name.
2. On success the account is created **and** permission is recorded for that app, with no permission screen, since registering there already shows they want to use it. (designer's call)
3. If the email exists: the form shows "You already have a Krotost account. Log in to use it with app-two." with a link to the login form that keeps the way back to the app. After logging in, the flow is "New to the app" above. **(owner)**

### Existing app-one users

app-one is treated like any other app, so existing users see the permission screen once, the next time they sign in. **(accepted in review)** No permissions are pre-filled for them.

## Data model

### New collection: `apps`

Managed by admins in `/admin`. Registers each app the hub will sign people in to.

| Field | Type | Notes |
|---|---|---|
| `name` | text, required | Shown to people, e.g. "app-two" |
| `slug` | text, required, unique | Stable id, e.g. `app-two`. Used as the token audience. |
| `origins` | array of text, required, at least one | Exact origins, e.g. `https://app-two.com`. An origin may belong to only one app. Include `http://localhost:3001` in dev databases. |
| `scopes` | select, hasMany, required | What the app asks for: `email`, `username`. `email` is mandatory on every app, enforced by validation, because downstream auto-provisioning needs it (see `auth/CLAUDE.md`). |

Access: admins only for create/update/delete and for reading through the API. The hub's own server code reads it through the Local API.

### New collection: `app-permissions`

One row per person per app.

| Field | Type | Notes |
|---|---|---|
| `user` | relationship to `users`, required | |
| `app` | relationship to `apps`, required | |
| `scopes` | select, hasMany, required | What was approved at the time |

The pair (`user`, `app`) is unique, enforced at the database level, so a double-click can't create two rows. Timestamps are on.

Access: admins can read and delete. Nobody creates or updates through the API, only the hub's server code. People cannot read rows via the API in this version, because there is no screen that needs it.

If an app later asks for more, its stored `scopes` no longer cover what it requests, so the person is asked again and the row is updated. Deleting a user or an app deletes their permission rows.

## The one gate

Add a single function in `src/utilities/`, used by **every** path that sends someone back to an app with a token. Direct calls to `issueRedirect` from pages and actions go away.

Given a user and a redirect URL, it:

1. Finds the registered app whose `origins` contains the redirect's origin. None found means an invalid sign-in link.
2. Looks up the person's permission row. If it covers all of the app's current `scopes`, it issues the token and returns the app URL with `token=ott_xxx`.
3. Otherwise it returns `/authorize?redirect=<R>`.

Callers just `redirect()` to whatever it returns.

| Path | Behaviour |
|---|---|
| `/login` page, already signed in | Goes through the gate |
| `/login` action | Goes through the gate |
| `/signup` action | Records the permission first, then goes through the gate |
| `/authorize` Allow action | Records the permission, then goes through the gate |

### Redirect validation

Login, sign-up and authorize validate redirects against registered **apps**, not `ALLOWED_ORIGINS`. `/logout` keeps using `isAllowedRedirect` (`ALLOWED_ORIGINS`) unchanged, and `ALLOWED_ORIGINS` stays as the CORS and CSRF list. Matching remains exact-origin, keeping today's checks for protocol and embedded credentials. (designer's call)

A consequence: `redirect` values pointing at an allowed origin with no registered app now show "This sign-in link is not valid."

## The `/authorize` page

- Requires a hub session. With none, it redirects to `/login?redirect=<R>`.
- Validates R against registered apps. If invalid, it shows the existing invalid-link error and no buttons.
- If permission is already on record, it passes straight through the gate, so a reloaded or bookmarked page behaves.
- Shows the app's name, the human-readable list of its scopes, and **Allow** / **Don't allow**.
- Both buttons post to server actions which re-check everything: session user from the cookie (never from the form), and the redirect, because the hidden field is untrusted.

**Don't allow** redirects to R with `error=access_denied` and no token.

## Token claims

The central JWT changes from `{ id, email, roles }` to:

| Claim | Present | Notes |
|---|---|---|
| `id` | Always | |
| `aud` | Always | The app's `slug` |
| `scope` | Always | Space-separated approved scopes, e.g. `email username` |
| `email` | When `email` approved | Always, in practice, since it is mandatory |
| `username` | When `username` approved and set | Older accounts may have none |
| `iss`, `iat`, `exp` | Always | Unchanged, 7200s |

`roles` is removed. No app uses it today: `app-one` doesn't read it and `api-app-one` doesn't verify tokens yet. Roles are the hub's own admin concept, and they stay in Payload's own session. (designer's call)

The token is signed from the permission's stored scopes, reading email and username fresh from the user, so a changed email shows up on next sign-in.

`verifyCentralToken` stays usable by the hub's tests, gaining an optional audience check. When `api-app-one` is built, it must check `aud`.

### Signing: move to RS256 **(owner)**

Tokens are signed with one shared secret today (`CENTRAL_AUTH_SECRET`, HS256), so anything holding it to check tokens could also forge them for any person and any app. That would leave `aud` and `scope` protecting only against mistakes. This project moves signing to RS256, as `auth/CLAUDE.md` already calls for. Nothing verifies tokens yet, so this is the cheapest time.

- The hub signs with a private key from a new `CENTRAL_AUTH_PRIVATE_KEY` environment variable. Keys are never committed. A small script generates a pair for each environment.
- The hub publishes the public key at `/.well-known/jwks.json`, with a `kid`, and tokens carry the same `kid` in their header. Only one key is active; rotating keys is out of scope, but this format allows it later. (designer's call)
- `verifyCentralToken` accepts RS256 only, so a token that claims a different algorithm is rejected.
- `CENTRAL_AUTH_SECRET` is removed from code, `.env.example`, test setup and the deployment list.
- A missing or invalid key must fail the way other signing errors do: the person sees "Sign-in is temporarily unavailable", and the private key is never logged.
- Tokens in flight need no handling, because `app-one` only reads `exp`.

## Hub forms

- `/login` and `/signup` show "Log in to `<app name>`" and "Create your account for `<app name>`" when a valid redirect is present, and their current generic titles otherwise.
- The duplicate-email error on `/signup` gets the wording in "Registering from the app", with a working link to `/login?redirect=<R>`.

## Changes to `app-one`

- `/login` page: buttons become **Log in** (was "Continue with Krotost") and **Create account**.
- `/callback`: when `error=access_denied` is present, redirect to `/login?denied=1`. It must be checked before the missing-token path, which currently goes to `/login-failed`.
- `/login` page: with `denied=1`, show "You didn't give app-one permission, so you haven't been signed in. You can try again any time." It must not attempt anything else with the value.
- Remove the line "You'll be sent to auth.krotost.com…" only if it no longer reads correctly; this is the builder's call.

The session and token handling in `app-one` is otherwise unchanged: it treats the token as opaque apart from `exp`.

## Rollout

Order matters, because login refuses any app that isn't registered.

**Before building (designer's call):** plain `pnpm dev` in `auth` loads `.env.local`, whose database appears to be the production one, and dev mode pushes schema to whatever it connects to. Add a `dev:test` script that loads `.env.test`, blanks the Redis variables, sets `SERVER_URL` to localhost and refuses to start on the `.env.local` database. Use only that for this work, or the new collections and the localhost seed could land in production.

**What the `.env.local` database looks like** (read-only check, 2026-11-06): it has `users`, `users_roles`, `users_sessions`, `media` and Payload's own tables, including the `enum_users_roles` type. It has no `username` column and no `apps` tables. Its `payload_migrations` table has only one row, `dev` with batch `-1`, last updated 2026-11-06 09:52 UTC, which matches the accidental local hub runs that day. So this database has been managed by dev-mode pushes and never by migrations. Confirm in Vercel that it is the one the deployed hub uses; the check couldn't show that.

**First migration (designer's call):** Payload's first generated migration creates the whole schema, including tables that already exist, so it can't run as generated. Use two migrations instead:

1. `baseline`: the schema as it stands, without `username` or the new collections. Its `up` does nothing on this database, and its snapshot gives the next migration something to compare against. Before relying on it, compare its schema against the real database and resolve any differences.
2. `app_permissions`: only the changes this project adds, generated by comparison with the baseline, plus the app-one row.

Payload's `migrate` stops to ask for confirmation when it finds the `dev` row, so production migration must be run interactively by a person. That row's handling must be confirmed during the rehearsal.

**Rehearse first (designer's call):** run the whole migration on a Neon branch copied from that database, and test login against it, before touching the real one. Keep that branch as the rollback point. The owner approves the real run separately; it is not part of building this.

**Local rehearsal result (2026-11-06):** on a local database given the same shape as the `.env.local` database (schema present, an account, no migration rows), `baseline` skipped itself and `app_permissions` applied, adding only tables, columns and indexes. The account was kept, and login, sign-up and the permission flow all worked on the result.

**Branch rehearsal result (2026-11-06):** the `.env.local` database's real schema matches `baseline` (columns, indexes, foreign keys, enums). On a Neon branch of it:
- `payload migrate` stops at a prompt because of the leftover `dev` row: "If you'd like to run migrations, data loss will occur. Would you like to proceed?" Answering no exits with nothing changed. The wording is generic: answering yes only sets the `dev` row aside, and hashes of the existing account, role, session, media and preference rows were identical before and after.
- The migration only added to the schema, the `app-one` row was created, and the result matches what the code expects. Sign-up, login and the permission flow worked through real `app-one`.
- The prompt needs a person at a terminal, so the migration can't run unattended in a build while the `dev` row exists. Deleting that row afterwards stops the prompt (tested on the branch). Never run `pnpm dev` against this database again, since that puts the row back.
- The seeded `app-one` origin is `https://app-one-eta-three.vercel.app`. The rehearsal changed it to localhost on the branch only.

**Found in final review:** localhost ports count as the same site, so local checks can't show cross-site behaviour. `tests/e2e/crossSite.e2e.spec.ts` covers it by running an app on `127.0.0.1`. The hub's own origin now comes from `SERVER_URL`, so `SERVER_URL` must be the hub's real address in production.

**Deploy (designer's call):**

1. Set `CENTRAL_AUTH_PRIVATE_KEY` in Vercel. Then migrate production by hand as a deliberate step, before deploying. The schema changes only add things (new tables, one nullable column), so the currently deployed hub keeps working on the migrated database. Don't run migrations from the Vercel build or at startup, so previews can't migrate a database they happen to point at.
2. The migration creates `apps` and `app-permissions`, adds `username`, and inserts the app-one row: origin `https://app-one-eta-three.vercel.app`, scopes `email` and `username` (the owner named both), so existing users only get asked once. Check the origin against production `ALLOWED_ORIGINS`. Dev and test databases get their row from a seed script, with the localhost origin.
3. Deploy the hub, then `app-one`. Vercel auto-deploys must not ship the hub before step 1 has run.
4. Sessions already held in `app-one` keep working until they expire, within 2 hours. Their tokens have no `aud`, which doesn't matter as nothing verifies them.

## Testing

Follow the repo's existing style: integration tests in `tests/int/`, against `.env.test`.

**Must be covered:**
- The gate: registered app with permission issues a token; without one goes to `/authorize`; app asking for more than was approved goes to `/authorize`; unregistered origin is refused.
- Every entry path goes through the gate: already-signed-in `/login`, the login action, the sign-up action and the Allow action can't return a token for an app with no permission, sign-up excepted because it records one.
- `/authorize`: no session redirects to login; invalid redirect is refused; form-supplied user or scope values are ignored; Don't allow records nothing and returns `error=access_denied`; double-submitted Allow leaves one row.
- Token: contains `aud` and approved scopes, excludes unapproved ones, no `roles`, omits `username` when unset.
- Access: regular users can't read, create or change `apps` or `app-permissions` through the API.

**End to end, in a browser, against real `app-one`:** register from the app; second app asks permission then doesn't ask again; Don't allow returns signed out with the message; duplicate email leads through login to the permission screen. A second registered app can be simulated with a second local `apps` row and app-one on another port.

## Risks

- **`tests/e2e/ssoLogin.e2e.spec.ts` will need changing.** It asserts `roles` in the token, uses an origin with no registered app, and already fails at its SSO step because Playwright's route stub doesn't catch redirect targets. That spec has the owner's uncommitted edits, which should be committed first.
- **Consent fatigue on rollout:** every existing app-one user sees one extra screen once.
- **Accounts without the `admin` role** lose `/admin` from the sign-up work. Check that production has an admin before deploying. This needs reading account data, so it is a separate approval.
- **Parallel e2e collisions:** specs share `dev@payloadcms.com`, so run with `--workers=1` until that's fixed.

## Left to the builder

- File and component names, and how scope labels are stored.
- Seed script form, and how the app-one row is created inside the migration.
- Styling of the permission screen, following the existing login styles.
- Exact caching of app lookups, if any. Accuracy matters more than speed here.
