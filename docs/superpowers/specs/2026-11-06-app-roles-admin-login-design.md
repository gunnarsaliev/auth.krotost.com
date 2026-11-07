# Per-app roles and hub login for the api-app-one admin panel

Status: draft for the owner's approval. Each decision is marked **(owner)** or (designer's call).

## Why

`api-app-one` holds data that staff need to work with, and it has its own separate accounts and passwords. The owner wants those staff to use their one Krotost account, with their rights held on the hub, so a person is added or removed in one place.

Today any logged-in `api-app-one` user can change `countries`, because only reading has a rule. This project closes that as well.

Depends on the app permissions project (`2026-11-06-app-permissions-design.md`), which is merged to `main` but not deployed, and on hub email verification, a separate project that comes first. **(owner)**

## Goals

1. People with `admin` or `editor` rights log in to the `api-app-one` admin panel with their Krotost account. **(owner)**
2. Rights are per app: a role on one app means nothing on another. **(owner)**
3. Hub admins and that app's own admins can give, change and remove roles on that app. **(owner)**
4. App admins do this on a page on the hub, `/manage`. **(owner)**
5. Password login to `api-app-one` is off. **(owner)**
6. Editors can create and edit but not delete. Admins can do everything in the panel. (designer's call)

## Non-goals

- `app-one` calling the API with its tokens. Tokens are issued per app, so this is a separate project.
- Roles other than `admin` and `editor`, or per-collection rights.
- A history of who changed which role. Rows keep their timestamps only.
- Showing who made an edit on `countries` or `media`. It would need author fields, and rules to keep staff details out of the public responses. (designer's call)
- Inviting someone by email who has no Krotost account.
- API keys. The owner plans to sell API access, with customers generating their own keys under rate limits. That is its own project, and nothing uses API passwords today, so no key type is built here. **(owner, scope split is the designer's call)**
- Removing a person's access instantly. See "Removing access".

## Anti-goals

These would be a failure even if the screens work:

- An ordinary Krotost account getting into the `api-app-one` panel.
- A password being typed anywhere except the hub.
- An app being able to grant a role by itself.
- An app admin gaining power over another app, or seeing the hub's account list.
- Being a hub admin silently granting access to an app's data.
- Public reading of `countries` breaking, since `app-one` depends on it.
- An app being left with no admin by accident.

## How it works for the person

**Staff member.** They open `/admin` on the API and are sent to the hub's login page. They log in, see the permission screen the first time, and return signed in to the panel. They never type a password on the API.

**Krotost account with no role.** They can log in on the hub, but the API shows a plain "you don't have access" page with a way to sign out.

**Coming back.** The API session lasts 2 hours. When it ends, they pass through the hub and come straight back if still signed in there.

**Signing out.** The panel's Log out button ends the API session and the hub session.

**App admin.** On `auth.krotost.com/manage` they see the apps they administer. For each they see who has a role, and can add someone by email, change a role or remove one. A link from the API panel takes them there.

## Hub changes

**Role list (`app-roles`).** One row links a person, an app and a role (`admin` or `editor`), unique per person and app. No row means no role. Hub admins can edit it in the hub's admin panel. Everyone else goes through `/manage`; ordinary REST and GraphQL access is hub admins only. (designer's call)

**Hub admins** have no automatic role on any app, and give themselves one like anyone else. **(owner chose per-app rights; this consequence is the designer's call)**

**`/manage`.** Every action re-checks the signed-in person on the server against that app:

- A hub admin can manage every app. An app admin can manage only apps where they hold `admin`.
- They see only people with a role on that app.
- Adding someone is by email, and only an account with a verified email can receive a role. If there's no such account, it says so and the person must register and verify first. This confirms whether an email has an account, as sign-up already does.
- An app's last admin can't be removed or downgraded, except by a hub admin. The check and the change must happen together, so two simultaneous changes can't remove the last admin.
- The page reads the session the way other hub pages do (`navigationHeaders`). Its actions use the strict check, never `navigationHeaders`.

**Token.** The hub adds a `role` claim only when the person has a role on the app the token is for. All existing rules stay: one gate, permission screen, `resolveAppRedirect` as the only route to a token. A person without a role still gets a token; refusing them is the app's job. (designer's call)

Role is not a permission screen line, because it isn't personal data and concerns only that app. This narrows the permissions spec's "no `roles` in tokens" rule, which was about hub roles; hub roles stay out of tokens. (designer's call)

## api-app-one changes

**Registration.** It's registered on the hub as an app with slug `api-app-one`, origin `https://api-app-one-tau.vercel.app`, and scopes `email` and `username`, and its origin is added to the hub's `ALLOWED_ORIGINS` so sign-out can return there.

**Login.** With no valid session, `/admin` redirects to the hub's `/login?redirect=<API>/callback`. `/callback` handles `error=access_denied` first, exchanges the one-time token on the server, and stores the token in an HttpOnly, `SameSite=Lax` cookie, `Secure` in production. It only returns to paths on the API.

**Checking the token.** A custom Payload auth strategy reads the cookie on each request and verifies the RS256 signature with the hub's public key from `/.well-known/jwks.json`, pinning the algorithm, issuer and audience `api-app-one`. It caches keys, and refetches when it sees an unknown `kid`. If the hub is unreachable and no key is cached, the person sees an error, never a signed-in state.

**CSRF.** Payload's own cookie check doesn't cover a custom cookie, so the strategy must refuse the cookie on requests that change data unless the `Origin` is the API's own. A browser test from another site must prove this.

**Local user record.** Created or updated from the token, matched on the hub's `id` and never on email, because email can change without verification. Holds email, username and the current role, so API admins can see who has logged in. The token's role is what counts on each request.

**Password login off.** `disableLocalStrategy` on `users`. Creating `users` through the API is refused. The "create first user" page and login, forgot-password and reset routes must not work; test each directly, since an open first-user page would let anyone become an admin.

**Rights in the panel.**

| | Read `countries`, `media` | Create, edit | Delete | Local users | Panel |
|---|---|---|---|---|---|
| Public | yes | no | no | no | no |
| Editor | yes | yes | no | no | yes |
| Admin | yes | yes | yes | yes | yes |

**Log out.** The panel's button is replaced so it clears the API cookie, then redirects through the hub's `/logout`.

## Removing access

A role change reaches the API when the person's next token is issued, within 2 hours at most. **(owner was told this and didn't object)** There is no way to cut someone off sooner in this project, which is why it's listed under Non-goals.

## Existing accounts and data

Old local accounts stop working but aren't deleted, and all data stays. Their password columns stay too (`disableLocalStrategy: { enableFields: true }`), so redeploying the previous version restores login without touching the database. A later migration removes them once the switch has proved itself, so unused credentials don't stay forever. (designer's call) `email` must stop being unique on `users`, or a staff member whose hub email matches an old local account couldn't get a record. Old accounts can't be matched to a hub account automatically, because matching on email would hand access to whoever holds that email on the hub. (designer's call)

Nothing found in the three repos logs in to the API with a password, and the owner's plans for keys are all future customers, so one API deploy turns password login off. (designer's reading of the owner's answer)

## Constraints

- Never connect to, migrate or deploy against `api-app-one`'s `.env` database or the hub's `.env.local` database without the owner's approval. Assume either may be production.
- Tests in `api-app-one` need a separate database and the same kind of guard as the hub's `dev:test`.
- Localhost ports count as the same site, so cross-site behaviour must be tested with an app on `127.0.0.1`, using real link clicks, as `tests/e2e/crossSite.e2e.spec.ts` does.
- Token verification in the API must not need the hub's private key or any shared secret.

## Rollout

1. Deploy and migrate the permissions project, then email verification, on the hub. Their deploy steps come before anything here.
2. Migrate and deploy the hub changes; register `api-app-one`; add its origin to `ALLOWED_ORIGINS`.
3. A hub admin gives the first person `admin` on `api-app-one`, before the API switches over, so nobody is locked out.
4. Rehearse the API migration on a Neon branch of its database, as was done for the hub.
5. Migrate and deploy the API.

Each real migration and deploy needs the owner's separate approval. Rollback for the API is redeploying the previous version, restoring from the branch point if the schema changed.

## Left to the builder

- How `/admin` is redirected (Next.js proxy or Payload admin components), and how the panel's login view is replaced.
- The migration that follows from the choices under "Existing accounts and data".
- Page layout for `/manage`, and whether the JWKS client is `jose` or `jsonwebtoken` with a small fetch.
- Whether `media` needs anything beyond the table above.
