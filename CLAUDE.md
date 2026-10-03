# Project Context: Central Auth Hub (`auth.krotost.com`)

The Central Auth Hub is a standalone Payload CMS 3.0 application serving as the primary Identity Provider (IdP) across the multi-app ecosystem [1, 2]. It is exclusively responsible for user credential management, central authentication, issuing central JWTs, and managing short-lived single-use tokens (OTT) for multi-domain redirects [2-4].

## Tech Stack

- **Framework**: Payload CMS 3.0 (Next.js App Router) [2, 3]
- **Language & Runtime**: TypeScript, Node.js
- **Database**: PostgreSQL (`@payloadcms/db-postgres`) [3]
- **Cryptography & Security**: JSON Web Tokens (`jsonwebtoken`), RS256 / SHA256 key signing [3]
- **Data Caching / OTT Store**: Redis or In-Memory DB (for single-use exchange tokens) [4]

---

# Architecture & Security Rules

### 1. Token & Expiration Policies

- **Central Users Collection**: Must maintain standard authentication enabled with a 2-hour JWT expiration (`tokenExpiration: 7200`) [3].
- **JWT Payload Requirements**: Signed central JWTs must contain at least `id` and `email` to allow downstream Resource Server auto-provisioning (`centralJwtStrategy`) [5].
- **One-Time Token (OTT) Rules**:
  - Tokens (`ott_xxx`) generated during login redirects must expire within 60 seconds [4, 6].
  - Tokens are single-use only and must be deleted or invalidated immediately upon first consumption at `/api/auth/exchange` [4, 6].

### 2. CORS & Network Boundaries

- Explicitly whitelist trusted client origins (`https://app-one.com`, `https://api.app-one.com`) in `payload.config.ts` [3].
- Do not use wildcards (`*`) for CORS in production environments.

---

# Code Style & Conventions

- **TypeScript**:
  - Enable strict mode (`strict: true` in `tsconfig.json`).
  - Keep Payload types in sync by running type generation whenever collections change (`npm run generate:types`).
  - Explicitly type custom endpoint parameters using Payload types (`PayloadRequest`, `NextResponse`).
- **Endpoint Structure**:
  - Place custom REST handlers inside `src/endpoints/` (e.g., `src/endpoints/exchange.ts`) [3].
  - Return standardized JSON responses: `{ success: boolean, data?: any, error?: string }`.
  - Always validate input payload parameters before attempting database or cache lookups.
- **Environment Variables**:
  - Never hardcode secrets. Always source from environment variables: `DATABASE_URI`, `PAYLOAD_SECRET`, `CENTRAL_AUTH_SECRET`, and `SERVER_URL`.

---

# Key Commands

```bash
# Development
npm run dev                  # Start dev server (http://localhost:3000)

# Build & Production
npm run build                # Compile Payload CMS & Next.js assets
npm start                    # Run production build

# Payload CLI & Types
npm run payload              # Run Payload CLI commands
npm run generate:types       # Regenerate payload-types.ts schema

# Testing & Quality
npm test                     # Run unit and integration tests
npm run lint                 # Run ESLint validation
```

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
