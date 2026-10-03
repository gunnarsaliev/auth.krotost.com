# Central Auth Hub — Technical Specs

Taken from the code itself (`package.json`, the config files and `src/`), as of 2026-10-03.

## Core stack

| Layer | Technology | Version |
|---|---|---|
| CMS / backend | Payload CMS 3 (`payload`, `@payloadcms/next`, `@payloadcms/ui`) | 3.90.1 |
| Web framework | Next.js (App Router, uses Turbopack) | 16.3.3 |
| UI | React / React DOM | 19.2.6 |
| Language | TypeScript, `strict: true`, target ES2022, ESM (`"type": "module"`) | 5.7.3 |
| Runtime | Node.js `^18.20.2 \|\| >=20.9.0` (Dockerfile uses `node:22.17.0-alpine`) | — |
| Package manager | pnpm 9–11 | — |
| Database | PostgreSQL via `@payloadcms/db-postgres` | 3.90.1 |
| Rich text | Lexical (`@payloadcms/richtext-lexical`) | 3.90.1 |
| Image processing | sharp | 0.35.4 |
| Tokens | `jsonwebtoken` | 9.0.3 |
| Token store | Upstash Redis (`@upstash/redis`, via the Vercel Marketplace) | 1.39.0 |
| API | REST, plus GraphQL (`graphql` ^16.8.1, which Payload includes by default) | — |

## Auth design

- **Users collection** (`src/collections/Users.ts`): uses Payload's built-in auth with `tokenExpiration: 7200` (2 hours). It has a `roles` field (`admin` / `user`) that is saved into the JWT, and only admins can change it.
- **Central JWT** (`src/utilities/jwt.ts`): signed with **HS256** using `CENTRAL_AUTH_SECRET`. The payload holds `{ id, email, roles }`, the issuer is `auth.krotost.com` and tokens expire after 7200s.
- **One-time tokens** (`src/utilities/ottStore.ts`): look like `ott_<48 hex chars>`, last 60 seconds and work only once (deleted the first time they're read). They're stored in **Upstash Redis** (`SET … EX 60`, consumed with atomic `GETDEL`). Without Redis variables, dev and tests use an in-memory store; production refuses to start the store without them.
- **Exchange endpoint** (`src/endpoints/exchange.ts`): `POST /api/auth/exchange` takes `{ token }` and returns `{ success, token }` or `{ success: false, error }`, with CORS headers.
- **Login** (`src/app/(frontend)/login/`): `GET /login?redirect=<url>` shows an email/password form. A server action logs in with Payload (setting the `payload-token` hub session cookie), then redirects to `<url>?token=ott_xxx`. With an existing hub session the form is skipped (SSO). `redirect` must be an allowed origin (`src/utilities/redirects.ts`, exact origin match).
- **Logout** (`src/app/(frontend)/logout/route.ts`): `GET /logout?redirect=<url>` ends the Payload session server-side, deletes the cookie, and redirects to `<url>` if allowed, otherwise `/login`.
- **CORS and CSRF** (`src/utilities/allowedOrigins.ts`): allowed origins come from the `ALLOWED_ORIGINS` environment variable (comma-separated). `localhost:3000` and `localhost:3001` are added automatically in development, and no wildcards are used.

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `PAYLOAD_SECRET` | Payload's own signing secret |
| `CENTRAL_AUTH_SECRET` | HS256 secret for central JWTs |
| `ALLOWED_ORIGINS` | Comma-separated CORS/CSRF whitelist, also the login/logout redirect allowlist |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis for one-time tokens (or `UPSTASH_REDIS_REST_URL` / `_TOKEN`) |

## Testing and tooling

- **Integration tests:** Vitest 4.0.18 with jsdom, in `tests/int/*.int.spec.ts`. They cover the JWT, the one-time token store, the exchange endpoint, CORS, allowed origins, redirect validation, and the login action and logout route.
- **Test environment:** tests load only `.env.test` (a separate dev database) via `tests/helpers/testEnv.ts`, refuse to run against the `.env.local` database, and never use Upstash.
- **End-to-end tests:** Playwright 1.58.2, in `tests/e2e/`, including the full login → token → exchange → SSO → logout flow.
- **Linting and formatting:** ESLint 9 with `eslint-config-next`, and Prettier 3.

## Commands

```bash
pnpm dev              # dev server on http://localhost:3000
pnpm build            # production build
pnpm start            # run production build
pnpm generate:types   # regenerate src/payload-types.ts
pnpm test             # integration + e2e tests
pnpm lint             # ESLint
```

## Where the code differs from CLAUDE.md

- **Signing algorithm:** CLAUDE.md says RS256, but the code uses **HS256** with a shared secret.
- **Variable name:** CLAUDE.md says `DATABASE_URI`, but the code reads `DATABASE_URL`.
- **Leftover MongoDB settings:** `docker-compose.yml` starts a Mongo service, even though the database adapter is Postgres.
- **Unused Dockerfile:** it needs `output: 'standalone'`, which isn't set in `next.config.ts`.
- **Starter files:** `src/app/my-route/` and the `Media` collection still look like leftovers from the starter template.
