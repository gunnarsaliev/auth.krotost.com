# Hub Email Verification and Password Reset Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People must confirm their email before any app gets a token for them, and they can reset a forgotten password. All emails go through Resend.

**Architecture:** Payload's `auth.verify` provides the `_verified` flag, and its login refuses `_verified === false`. The hub owns everything around it: its own verification tokens and resend, a 24-hour window counted from the account's `createdAt`, a confirm page with a button, and forgot/reset pages built on Payload's `forgotPassword`/`resetPassword` operations. `resolveAppRedirect` re-reads the account and refuses unless `_verified === true`. Payload's public verify route and GraphQL mutations on `users` are closed. Emails go through one adapter, chosen by environment: Resend with a key, a capture adapter in development and tests, and a hard failure in production without a key.

**Tech Stack:** Payload 3.90.1, Next.js 16.3.3 (App Router, server actions), Postgres, `@payloadcms/email-resend@3.90.1`, `@upstash/redis`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-06-email-verification-design.md`

## Global Constraints

- Never connect to, migrate or deploy against the `.env.local` database. Tests and runs use `.env.test` only. Use `pnpm dev:test`, never plain `pnpm dev`.
- Tests and `pnpm dev:test` must never reach Resend: `RESEND_API_KEY` is blanked in `scripts/dev-test.mjs`, `tests/helpers/testEnv.ts` and the Playwright `webServer.env`.
- Never log, print or commit `RESEND_API_KEY`. Log links containing tokens only when `NODE_ENV === 'development'`.
- Links are built from `SERVER_URL`, never from the request host.
- Verification window: `24 * 60 * 60 * 1000` ms from the account's `createdAt`, for every link and every resend.
- Reset link lifetime: `auth.forgotPassword.expiration = 60 * 60 * 1000`.
- Sending limits per address (lowercased, trimmed): 1 per 60 s and 5 per 86 400 s, shared by resend and forgot-password.
- "Unverified" means `_verified === false` exactly. Rows where `_verified` is null are never deleted by these rules. Accounts whose `roles` contain anything other than `'user'` are never deleted by them either.
- Sender: `EMAIL_FROM`, default `no-reply@krotost.com`. Sender name `Krotost`.
- Minimum password length stays 8, as in sign-up.
- Use `navigationHeaders` only in pages, never in actions.
- `resolveAppRedirect` stays the only route to a token, so `tests/int/gateCoverage.int.spec.ts` must keep passing unchanged.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Session that predates verification or outlives a change.** A person signed in on the hub before this ships, whose account has `_verified` null, opens `/login?redirect=<app>`. Expected: no token, and a message to confirm their email. Covered in Task 4: `refuses a signed-in user whose flag is empty`.
2. **Mixed-case or padded email.** Someone registers as `Person@Example.com `, then resends or resets with `person@example.com`. Expected: one account, one rate-limit bucket, and the email is found. Covered in Task 2 (`limits case-insensitively`) and Task 6 (`finds an unverified holder regardless of case`).
3. **Double-pressing Confirm, or an old link after a new one was sent.** Expected: the first press verifies. A later press, or an old token after a resend replaced it, shows "used or expired" and never an error page. Covered in Task 5: `a used token shows the used-or-expired message`.
4. **A reset link opened after the account was verified another way.** Expected: the password changes, but permissions and username are **not** cleared, because the account was already verified. Covered in Task 8: `reset of a verified account keeps permissions and username`.
5. **Sending fails (Resend down).** Expected: sign-up still shows "Check your email" with Resend, the error is logged, and the account isn't reported as taken. Covered in Task 6: `still shows check-your-email when sending fails`.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/email/adapter.ts` (new) | `createEmailAdapter()`: picks Resend, capture, or a production failure |
| `src/email/capture.ts` (new) | Capture adapter: in-memory list, optional JSON files in `EMAIL_CAPTURE_DIR`, link logged in development |
| `src/email/templates.ts` (new) | Link builders and the two email bodies |
| `src/utilities/redis.ts` (new) | `getRedis()`, shared by the OTT store and the send limits |
| `src/utilities/sendLimit.ts` (new) | `allowEmailSend(email)` |
| `src/utilities/verification.ts` (new) | Window rules, token issue, token lookup, unverified-holder lookup, takeover cleanup |
| `src/collections/Users.ts` | `auth.verify`, `forgotPassword`, field access, closed verify endpoint, GraphQL mutations off |
| `src/utilities/appGate.ts` | Refuses unverified accounts |
| `src/app/(frontend)/signup/*` | Check-your-email state, rules for unverified holders |
| `src/app/(frontend)/verify/*` (new) | Confirm page and resend |
| `src/app/(frontend)/login/*` | Unverified messages, confirmed and reset notices, forgot-password link |
| `src/app/(frontend)/forgot-password/*` (new) | Request form |
| `src/app/(frontend)/reset-password/*` (new) | New-password form, takeover cleanup |
| `src/migrations/<timestamp>_email_verification.ts` (new) | `_verified`, `_verification_token` columns |
| `tests/helpers/emails.ts` (new) | Read captured emails, extract links |
| `tests/helpers/seedUser.ts` | Seeds verified users |

---

### Task 1: Email adapter, templates and test isolation

**Files:**
- Create: `src/email/adapter.ts`, `src/email/capture.ts`, `src/email/templates.ts`, `tests/helpers/emails.ts`, `tests/int/emailAdapter.int.spec.ts`, `tests/int/emailTemplates.int.spec.ts`
- Modify: `src/payload.config.ts`, `package.json` (add `@payloadcms/email-resend@3.90.1`), `scripts/dev-test.mjs`, `tests/helpers/testEnv.ts`, `playwright.config.ts`, `.env.example`

**Interfaces:**
- Produces:
  - `createEmailAdapter(env?: NodeJS.ProcessEnv): EmailAdapter` from `@/email/adapter`
  - `capturedEmails(): CapturedEmail[]` and `clearCapturedEmails(): void` from `@/email/capture`, where `CapturedEmail = { to: string; subject: string; html: string; text: string }`
  - `verifyLink(token: string, redirect?: string): string` returns `${SERVER_URL}/verify?token=…[&redirect=…]`
  - `resetLink(token: string): string` returns `${SERVER_URL}/reset-password?token=…`
  - `verificationEmail(link: string): { subject: string; html: string; text: string }`
  - `resetEmail(link: string): { subject: string; html: string; text: string }`
  - tests: `readEmailsTo(dir: string, to: string): Promise<CapturedEmail[]>`, `linkIn(email: CapturedEmail, path: '/verify' | '/reset-password'): string`

- [ ] **Step 1: Install the adapter.** Run `pnpm add @payloadcms/email-resend@3.90.1`. Expected: `package.json` lists it at exactly `3.90.1`.

- [ ] **Step 2: Write failing tests in `tests/int/emailAdapter.int.spec.ts`**

```ts
it('uses Resend when RESEND_API_KEY is set', () => {
  expect(createEmailAdapter({ NODE_ENV: 'production', RESEND_API_KEY: 're_x' } as never)).toBeTypeOf('function')
  // and the resolved adapter's name is 'resend-rest' when called with { payload: fakePayload }
})
it('refuses to start in production without a key', () => {
  expect(() => createEmailAdapter({ NODE_ENV: 'production', RESEND_API_KEY: '' } as never)).toThrow(/RESEND_API_KEY/)
})
it('captures in tests instead of sending', async () => {
  const adapter = createEmailAdapter({ NODE_ENV: 'test' } as never)({ payload: fakePayload })
  clearCapturedEmails()
  await adapter.sendEmail({ to: 'a@b.test', subject: 'S', html: '<a href="x">x</a>', text: 'x' })
  expect(capturedEmails()).toEqual([expect.objectContaining({ to: 'a@b.test', subject: 'S' })])
})
it('writes captured emails to EMAIL_CAPTURE_DIR when set', async () => { /* temp dir, one .json file whose content parses to the message */ })
it('uses EMAIL_FROM, defaulting to no-reply@krotost.com', () => { /* adapter.defaultFromAddress */ })
```

Check the Resend adapter's `name` in `node_modules/@payloadcms/email-resend/dist/index.js` and assert that exact value.

- [ ] **Step 3: Write failing tests in `tests/int/emailTemplates.int.spec.ts`**

```ts
it('builds the verify link from SERVER_URL, never the request', () => {
  vi.stubEnv('SERVER_URL', 'https://auth.krotost.com')
  expect(verifyLink('t0k', 'https://app.test/callback'))
    .toBe('https://auth.krotost.com/verify?token=t0k&redirect=https%3A%2F%2Fapp.test%2Fcallback')
  expect(verifyLink('t0k')).toBe('https://auth.krotost.com/verify?token=t0k')
})
it('builds the reset link', () => { expect(resetLink('r')).toBe('https://auth.krotost.com/reset-password?token=r') })
it('verification email says what it does, 24 hours, and ignore-if-not-you', () => {
  const { subject, html, text } = verificationEmail('https://auth.krotost.com/verify?token=t')
  expect(subject).toBe('Confirm your Krotost email')
  for (const body of [html, text]) {
    expect(body).toContain('https://auth.krotost.com/verify?token=t')
    expect(body).toMatch(/24 hours/)
    expect(body).toMatch(/ignore this email/i)
  }
})
it('reset email says 1 hour and ignore-if-not-you', () => { /* subject 'Reset your Krotost password', /1 hour/ */ })
it('escapes the link in HTML', () => { /* a link containing & renders as &amp; in html */ })
```

- [ ] **Step 4: Run them.** `pnpm test:int tests/int/emailAdapter.int.spec.ts tests/int/emailTemplates.int.spec.ts`. Expected: FAIL, modules not found.

- [ ] **Step 5: Implement `src/email/templates.ts`, `src/email/capture.ts`, `src/email/adapter.ts`.**
  - `SERVER_URL` is read at call time, so stubs work. Strip a trailing `/`.
  - Capture keeps its list on `globalThis.__capturedEmails`, for the same reason `ottStore.ts` keeps its Map there. With `EMAIL_CAPTURE_DIR` set, it also writes `<Date.now()>-<random>.json`. In `NODE_ENV === 'development'` it logs `to`, `subject` and the first link in the text.
  - `createEmailAdapter(env = process.env)`: with a key, `resendAdapter({ apiKey, defaultFromAddress: env.EMAIL_FROM || 'no-reply@krotost.com', defaultFromName: 'Krotost' })`. In production without a key, throw `Error('RESEND_API_KEY is not set: the hub cannot send verification or reset emails')`. Otherwise, use capture.

- [ ] **Step 6: Wire `email: createEmailAdapter()` into `src/payload.config.ts`.**

- [ ] **Step 7: Make sure tests and local runs can't reach Resend.**
  - `scripts/dev-test.mjs`: add `'RESEND_API_KEY'` to the blanked list.
  - `tests/helpers/testEnv.ts`: add `delete process.env.RESEND_API_KEY`, and set `process.env.EMAIL_CAPTURE_DIR ||= path.join(os.tmpdir(), 'krotost-e2e-emails')`.
  - `playwright.config.ts` `webServer.env`: add `RESEND_API_KEY: ''` and `EMAIL_CAPTURE_DIR: process.env.EMAIL_CAPTURE_DIR ?? ''`.
  - `tests/int/devTestEnv.int.spec.ts`: add a test that `dev-test.mjs` blanks `RESEND_API_KEY`, in that file's existing style.
  - `.env.example`: add `RESEND_API_KEY=` and `EMAIL_FROM=no-reply@krotost.com`, with a comment saying the key is required in production and that dev and tests capture emails instead.

- [ ] **Step 8: Write `tests/helpers/emails.ts`.** `readEmailsTo` reads every JSON file in the directory and filters by `to`, sorted oldest first. `linkIn` returns the first `href` whose path is the given path, and throws if there is none.

- [ ] **Step 9: Run them.** Run the two specs plus `devTestEnv`, then `pnpm exec tsc --noEmit`. Expected: PASS, and tsc clean.

- [ ] **Step 10: Commit.** Message: `feat(email): Resend adapter, capture in dev and tests, templates`.

---

### Task 2: Shared Redis and sending limits

**Files:**
- Create: `src/utilities/redis.ts`, `src/utilities/sendLimit.ts`, `tests/int/sendLimit.int.spec.ts`
- Modify: `src/utilities/ottStore.ts` (use `getRedis()`), `tests/int/ottStore.int.spec.ts` only if imports change

**Interfaces:**
- Produces:
  - `getRedis(): Redis | null`. This is a memoised `@upstash/redis` client built from `UPSTASH_REDIS_REST_URL`/`_TOKEN` or `KV_REST_API_URL`/`_TOKEN`. It throws in production without them, using `ottStore.ts`'s current message, and returns `null` otherwise.
  - `allowEmailSend(email: string): Promise<boolean>`. It returns `true` and records the send if the address is under both limits, and `false` otherwise.

- [ ] **Step 1: Write failing tests** (memory backend, `vi.useFakeTimers()`)

```ts
it('allows one per minute', async () => {
  expect(await allowEmailSend('a@b.test')).toBe(true)
  expect(await allowEmailSend('a@b.test')).toBe(false)
  vi.advanceTimersByTime(60_000)
  expect(await allowEmailSend('a@b.test')).toBe(true)
})
it('allows five per day', async () => { /* 5 sends 61 s apart → true; 6th → false; after 86 400 s → true */ })
it('limits case-insensitively', async () => {
  expect(await allowEmailSend(' Person@Example.com ')).toBe(true)
  expect(await allowEmailSend('person@example.com')).toBe(false)
})
it('keeps addresses separate', async () => { /* a@ then b@ both true */ })
```

Use a test-only reset of the memory store, exported as `__resetSendLimitsForTests`.

- [ ] **Step 2: Run it.** `pnpm test:int tests/int/sendLimit.int.spec.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Redis: `SET mail:min:<email> 1 NX EX 60`. If that fails, return false. Otherwise `INCR mail:day:<email>`, and set `EXPIRE 86400` when the result is 1. Return `count <= 5`.
  - Memory: a `globalThis` Map of `{ minuteUntil, dayCount, dayUntil }`.
  - Switch `ottStore.ts` to `getRedis()`, with no behaviour change.

- [ ] **Step 4: Run them.** Run `sendLimit` and `ottStore`. Expected: PASS.

- [ ] **Step 5: Commit.** Message: `feat: per-address email sending limits`.

---

### Task 3: Users collection: verification on, fields locked, Payload's verify routes closed

**Files:**
- Modify: `src/collections/Users.ts`, `src/payload-types.ts` (run `pnpm generate:types`), `tests/helpers/seedUser.ts`, `tests/int/usersAccess.int.spec.ts`
- Create: `src/migrations/<timestamp>_email_verification.ts` and `.json`, and update `src/migrations/index.ts`
- Test: `tests/int/usersAccess.int.spec.ts`, `tests/int/api.int.spec.ts`

**Interfaces:**
- Consumes: `verifyLink`, `resetLink`, `verificationEmail`, `resetEmail` (Task 1)
- Produces: `User` gains `_verified?: boolean | null`. Test helper `seedTestUser` creates `_verified: true` with `disableVerificationEmail: true`.

- [ ] **Step 1: Write failing tests in `usersAccess.int.spec.ts`.** Seed spec users with `_verified: true, disableVerificationEmail: true` unless a test needs otherwise.

```ts
it('stops a user from verifying themselves', async () => {
  const fresh = await payload.create({ collection: 'users', data: { email: `fresh${DOMAIN}`, password: PASSWORD, roles: ['user'] } })
  await payload.update({ collection: 'users', id: fresh.id, data: { _verified: true }, overrideAccess: false, user: { ...fresh, collection: 'users' } })
  expect((await payload.findByID({ collection: 'users', id: fresh.id }))._verified).toBe(false)
})
it('lets a hub admin mark an account verified', async () => { /* overrideAccess:false, user: admin → true */ })
it('stops a user changing their own email', async () => { /* update email as member → email unchanged */ })
it('lets a hub admin change an email', async () => { /* as admin → changed */ })
it('closes Payload’s public verify route', async () => {
  // POST /api/users/verify/<real token read via payload.db.findOne> through the REST handler
  // (same way api.int.spec.ts calls REST) → status 403, and the account stays unverified
})
it('has no verifyEmail GraphQL mutation for users', async () => {
  // POST /api/graphql { query: 'mutation { verifyEmailUser(token: "x") }' } → errors mention unknown field
})
it('sends the hub’s own email when an admin creates an account', async () => {
  // clearCapturedEmails(); payload.create(...) → one captured email whose link starts with `${SERVER_URL}/verify?token=`
})
```

- [ ] **Step 2: Run them.** `pnpm test:int tests/int/usersAccess.int.spec.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Change `src/collections/Users.ts`.**
  - `auth.verify = { generateEmailSubject: () => verificationEmail('').subject, generateEmailHTML: ({ token }) => verificationEmail(verifyLink(token)).html }`.
  - `auth.forgotPassword = { expiration: 60 * 60 * 1000, generateEmailSubject: …, generateEmailHTML: ({ token }) => resetEmail(resetLink(token)).html }`.
  - Add field overrides, which Payload merges into its base auth fields: `{ name: 'email', type: 'email', access: { update: adminOnly } }` and `{ name: '_verified', type: 'checkbox', access: { read: adminOnly, create: adminOnly, update: adminOnly } }`.
  - Add `endpoints: [{ path: '/verify/:id', method: 'post', handler: () => Response.json({ success: false, error: 'Not found' }, { status: 403 }) }]`. Custom endpoints are matched before Payload's own.
  - Add `graphQL: { disableMutations: true }`.
  - If a field override drops the `email` base field's `required`/`unique`/`index`, that's a bug. Assert on the sanitised config, so `payload.collections.users.config.fields` still has the email field with `unique: true`.

- [ ] **Step 4: Update `tests/helpers/seedUser.ts`.** It creates with `_verified: true` and `disableVerificationEmail: true`.

- [ ] **Step 5: Generate types and the migration.**
  - `pnpm generate:types`.
  - `node --env-file=.env.test node_modules/payload/bin.js migrate:create email_verification`.
  - Expected: the migration only adds `_verified boolean` and `_verification_token varchar` to `users`, plus anything else Payload now needs for reset, if it's missing. Read it, and remove anything unrelated.

- [ ] **Step 6: Run them.** Run `usersAccess`, `api`, then the whole `pnpm test:int` and `pnpm exec tsc --noEmit`. Expected: PASS, apart from failures in sign-up, login and gate specs that Tasks 4 to 7 change. List them in the commit body.

- [ ] **Step 7: Commit.** Message: `feat(users): email verification fields, closed verify routes, migration`.

---

### Task 4: The gate refuses unverified accounts

**Files:**
- Modify: `src/utilities/appGate.ts`, `tests/helpers/fakePayload.ts` (add `findByID` returning a configurable user), `tests/int/appGate.int.spec.ts`, `tests/int/authorizeAction.int.spec.ts`, `tests/int/loginAction.int.spec.ts`
- Modify: `src/app/(frontend)/login/page.tsx`, `src/app/(frontend)/authorize/page.tsx` and `actions.ts`. They show the message when the gate refuses for this reason.

**Interfaces:**
- Produces: `class UnverifiedAccountError extends Error` from `@/utilities/appGate`. `resolveAppRedirect` throws it, after the app check and before the permission check, when a fresh `payload.findByID({ collection: 'users', id: user.id, depth: 0 })` has `_verified !== true`. The passed-in `user` object is never trusted for the flag, because field read access hides it.
- Produces: `CONFIRM_EMAIL_FIRST = 'Confirm your email to continue. Check your inbox for the link.'` in `src/app/(frontend)/login/messages.ts`.

- [ ] **Step 1: Write failing tests in `appGate.int.spec.ts`.**

```ts
it('refuses an account with _verified false', async () => { fake.setUser({ ...user, _verified: false }); await expect(resolveAppRedirect(...)).rejects.toBeInstanceOf(UnverifiedAccountError) })
it('refuses a signed-in user whose flag is empty', async () => { /* _verified: null and undefined → UnverifiedAccountError */ })
it('reads the flag from the database, not the session user', async () => { /* passed user has _verified: true, findByID returns false → refused */ })
it('still issues a token for a verified account', async () => { /* _verified: true → redirect with ott_ */ })
it('still sends invalid redirects to InvalidAppRedirectError first', async () => { /* unknown app + unverified → InvalidAppRedirectError */ })
```

  In `loginAction.int.spec.ts`, signed-in unverified with a redirect returns `{ error: CONFIRM_EMAIL_FIRST }`. In `authorizeAction.int.spec.ts`, Allow by an unverified account returns `CONFIRM_EMAIL_FIRST` and records no permission row.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement the check.**
  - Add the check to `resolveAppRedirect`.
  - In `login/actions.ts`, `login/page.tsx` (SSO branch), `authorize/actions.ts` and `authorize/page.tsx`, map `UnverifiedAccountError` to `CONFIRM_EMAIL_FIRST`, the same way `InvalidAppRedirectError` maps to `INVALID_REDIRECT`.
  - Authorize must check that the account is verified before `grantPermission`, so an unverified account can't record permission through Allow.
  - Default `fakePayload` users to `_verified: true`, so unrelated specs keep passing.

- [ ] **Step 4: Run them.** Run `pnpm test:int`, including `gateCoverage`. Expected: the gate, login and authorize specs PASS. `gateCoverage` is unchanged.

- [ ] **Step 5: Commit.** Message: `feat(gate): refuse tokens to unverified accounts`.

---

### Task 5: Verification rules, confirm page and resend

**Files:**
- Create: `src/utilities/verification.ts`, `src/app/(frontend)/verify/page.tsx`, `src/app/(frontend)/verify/VerifyForm.tsx`, `src/app/(frontend)/verify/ResendForm.tsx`, `src/app/(frontend)/verify/actions.ts`, `src/app/(frontend)/verify/messages.ts`, `tests/int/verification.int.spec.ts`, `tests/int/verifyAction.int.spec.ts`

**Interfaces:**
- Consumes: `allowEmailSend` (Task 2), `verifyLink`, `verificationEmail` (Task 1), `findAppForRedirect`
- Produces, from `@/utilities/verification`:
  - `VERIFY_WINDOW_MS = 24 * 60 * 60 * 1000`
  - `withinWindow(user: Pick<User, 'createdAt'>, now?: number): boolean`
  - `isUnverified(user: Pick<User, '_verified'>): boolean`, meaning `=== false`
  - `isDeletableUnverified(user: Pick<User, '_verified' | 'roles'>): boolean`, meaning `isUnverified` and every role is `'user'`
  - `issueVerification(payload: Payload, user: Pick<User, 'id' | 'email'>, redirect?: string): Promise<void>`. It writes a new `randomBytes(32).toString('hex')` to `_verificationToken` with `payload.db.updateOne`, then sends `verificationEmail(verifyLink(token, redirect))` with `payload.sendEmail`. It throws if sending throws.
  - `findByVerificationToken(payload: Payload, token: string): Promise<User | null>`, using `payload.db.findOne` on `_verificationToken`
  - `findUserByEmail(payload: Payload, email: string): Promise<User | null>`, using a lowercased, trimmed `find` with `overrideAccess: true`, `limit: 1`
- Produces, from `verify/actions.ts`:
  - `confirmEmailAction(prev: VerifyState, formData: FormData): Promise<VerifyState>`, with fields `token` and `redirect`
  - `resendAction(prev: ResendState, formData: FormData): Promise<ResendState>`, with fields `email` and `redirect`. It's used by sign-up and login too.
- Produces, in `verify/messages.ts` (exact copy):
  - `LINK_USED_OR_EXPIRED = 'This link has already been used or has expired.'`
  - `WINDOW_ENDED = 'This account wasn’t confirmed within 24 hours. Register again to continue.'`
  - `RESEND_SENT = 'If that address is waiting to be confirmed, we’ve sent a new link.'`
  - `EMAIL_CONFIRMED = 'Email confirmed. Log in to continue.'`

- [ ] **Step 1: Write failing tests in `verification.int.spec.ts`** (real database, `DOMAIN = '@verification-spec.test'`)

```ts
it('withinWindow is true at 23h59m and false at 24h', () => { … })
it('isUnverified only for exactly false', () => { expect([false, null, undefined, true].map((v) => isUnverified({ _verified: v }))).toEqual([true, false, false, false]) })
it('isDeletableUnverified refuses any role beyond user', () => { … roles ['user','admin'] → false })
it('issueVerification replaces the token and emails the new link', async () => {
  // create unverified user; issue twice; findByVerificationToken(first) → null; (second) → user
  // captured email link === verifyLink(second, redirect)
})
it('findUserByEmail ignores case and spaces', async () => { … })
```

- [ ] **Step 2: Write failing tests in `verifyAction.int.spec.ts`** (real database, `next/navigation` mocked as in `signupAction.int.spec.ts`)

```ts
it('confirming verifies and redirects to login with the app and verified=1', async () => {
  // → redirect `/login?redirect=<enc callback>&verified=1`; findByID → _verified true, _verificationToken null
})
it('drops an invalid redirect', async () => { /* redirect 'https://evil.test/x' → `/login?verified=1` */ })
it('a used token shows the used-or-expired message', async () => { /* second confirm → { error: LINK_USED_OR_EXPIRED, canResend: true } */ })
it('a token past the window shows WINDOW_ENDED and does not verify', async () => {
  // set createdAt 25h ago via payload.db.updateOne → { error: WINDOW_ENDED, canResend: false }; still false
})
it('resend sends inside the window', async () => { /* one captured email */ })
it('resend sends nothing past the window, for verified accounts, or for unknown emails, and answers the same', async () => {
  // each → { message: RESEND_SENT }, zero captured emails
})
it('resend respects the sending limit and answers the same', async () => { /* 2nd immediate → RESEND_SENT, 1 email total */ })
it('resend still answers RESEND_SENT when sending fails, and logs', async () => { … })
it('the page itself never verifies on GET', async () => {
  // render verify/page.tsx with searchParams { token } and check the account is still unverified, and the output has a "Confirm my email" button
})
```

- [ ] **Step 3: Run them.** Expected: FAIL.

- [ ] **Step 4: Implement `src/utilities/verification.ts` and the `verify/` route.**
  - The page is a server component that shows `VerifyForm`: a hidden token and redirect, and a **Confirm my email** button. It doesn't touch the database.
  - `confirmEmailAction`: find the account by token. If there's none, return `LINK_USED_OR_EXPIRED` with `canResend: true`. If it's outside the window, return `WINDOW_ENDED` with a link to `/signup` (carrying the redirect if valid). Otherwise, `payload.update({ collection: 'users', id, data: { _verified: true } })`. Payload's `_verified` hook clears the token. Then redirect.
  - `ResendForm` is shown when `canResend` is set, and from sign-up and login.

- [ ] **Step 5: Show the confirmed notice on login.** In `login/page.tsx`, `verified=1` shows `EMAIL_CONFIRMED` above the form. There's no other effect.

- [ ] **Step 6: Run them.** Expected: PASS.

- [ ] **Step 7: Commit.** Message: `feat: confirm-email page and resend`.

---

### Task 6: Sign-up waits for confirmation

**Files:**
- Modify: `src/app/(frontend)/signup/actions.ts`, `messages.ts`, `SignupForm.tsx`, `tests/int/signupAction.int.spec.ts`, `tests/helpers/fakePayload.ts` (users list for `find` by email/username, `delete`, `findByID`)

**Interfaces:**
- Consumes: `issueVerification`, `findUserByEmail`, `isDeletableUnverified`, `withinWindow` (Task 5), `ResendForm` (Task 5)
- Produces: `SignupState` gains `checkEmail?: { email: string; redirect?: string }`. Add the message `PENDING_VERIFICATION = 'This email is waiting to be verified. Check your inbox, or reset your password to take it over.'` with a link to `/forgot-password`.

- [ ] **Step 1: Rewrite and add failing tests in `signupAction.int.spec.ts`.**

```ts
it('creates the account, sends a verification email, and does not sign in', async () => {
  // state.checkEmail = { email, redirect: CALLBACK }; mocks.login not called; no redirect
  // create called with disableVerificationEmail: true; issueVerification sent one email whose link carries the redirect
})
it('records permission for the app at sign-up', async () => { /* fake.permissions has one row for FAKE_APP */ })
it('still shows check-your-email when sending fails', async () => { /* sendEmail throws → checkEmail set, logger.error called, not EMAIL_TAKEN */ })
it('an unverified holder under 24h gets PENDING_VERIFICATION and keeps its password', async () => { /* no create, no update of the holder */ })
it('an unverified holder over 24h is deleted with its permissions, then the new account is created', async () => { … })
it('an expired unverified holder of only the username is deleted too', async () => { … })
it('finds an unverified holder regardless of case', async () => { /* holder 'person@example.com', form 'Person@Example.com ' */ })
it('never deletes a holder with an empty flag or a role beyond user', async () => { /* EMAIL_TAKEN / accountExists as today */ })
it('a verified holder still gets the log-in prompt', async () => { /* accountExists(app.name) with loginHref */ })
```

  Remove the old expectations that sign-up signs in and redirects with a token.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Lowercase and trim `email`.
  - Before `create`, look up the holders of the email and of the username. Apply the rules in the test names: delete with `payload.delete({ collection: 'users', id })`, whose existing `beforeDelete` removes permission rows.
  - Create with `disableVerificationEmail: true`.
  - If there's an app, call `grantPermission`.
  - Call `issueVerification(payload, user, app ? redirectParam : undefined)` inside try/catch, logging failures.
  - Return `{ checkEmail }`. Remove the `login()` and `resolveAppRedirect` calls from this action.
  - `SignupForm`: when `state.checkEmail` is set, replace the form with "Check your email": the address, a line saying the link lasts 24 hours, and `ResendForm`.

- [ ] **Step 4: Run them.** Run `signupAction`, then `pnpm test:int`. Expected: PASS.

- [ ] **Step 5: Commit.** Message: `feat(signup): confirm email before signing in`.

---

### Task 7: Login tells unverified people what to do

**Files:**
- Modify: `src/app/(frontend)/login/actions.ts`, `messages.ts`, `LoginForm.tsx`, `tests/int/loginAction.int.spec.ts`

**Interfaces:**
- Consumes: `UnverifiedEmail` from `payload`, `findUserByEmail`, `withinWindow` (Task 5), `WINDOW_ENDED` (Task 5), `ResendForm`
- Produces: `LoginState` gains `resendEmail?: string` and `signupHref?: string`.

- [ ] **Step 1: Write failing tests.**

```ts
it('right password, unverified, inside the window → CONFIRM_EMAIL_FIRST with resend', async () => {
  // login mock throws new UnverifiedEmail({ t }) → { error: CONFIRM_EMAIL_FIRST, resendEmail: email }
})
it('right password, unverified, past the window → WINDOW_ENDED with sign-up link', async () => { … })
it('wrong password on an unverified account → INVALID_CREDENTIALS', async () => {
  // login mock throws AuthenticationError → INVALID_CREDENTIALS, no resendEmail
})
```

  Check the `UnverifiedEmail` constructor's arguments in `node_modules/payload/dist/errors/UnverifiedEmail.js`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement the catch branch.**
  - Only `error instanceof UnverifiedEmail` gets the new messages. Everything else stays `INVALID_CREDENTIALS`.
  - Add a **Forgot password?** link to `/forgot-password` under the password field in `LoginForm`.

- [ ] **Step 4: Run them.** Expected: PASS.

- [ ] **Step 5: Commit.** Message: `feat(login): guide unverified accounts`.

---

### Task 8: Forgot and reset password, with takeover cleanup

**Files:**
- Create: `src/app/(frontend)/forgot-password/page.tsx`, `ForgotForm.tsx`, `actions.ts`, `src/app/(frontend)/reset-password/page.tsx`, `ResetForm.tsx`, `actions.ts`, `messages.ts`, `tests/int/passwordReset.int.spec.ts`
- Modify: `src/utilities/verification.ts` (add `takeOverIfUnverified`), `src/app/(frontend)/login/page.tsx` (show `reset=1` notice)

**Interfaces:**
- Consumes: `allowEmailSend`, `isUnverified`, `findUserByEmail`
- Produces:
  - `takeOverIfUnverified(payload: Payload, user: User): Promise<void>`. If `isUnverified(user)`, it sets `_verified: true` and `username: null`, and deletes `app-permissions` where `user` equals `user.id`. Otherwise it does nothing.
  - `forgotPasswordAction(prev, formData): Promise<{ sent?: true; error?: string }>`
  - `resetPasswordAction(prev, formData): Promise<{ error?: string }>`, with fields `token` and `password`
  - Copy: `RESET_SENT = 'If an account exists for that address, we’ve sent a link to reset the password. It lasts 1 hour.'`, `RESET_LINK_INVALID = 'This reset link has already been used or has expired.'`, `PASSWORD_RESET = 'Password changed. Log in with your new password.'`

- [ ] **Step 1: Write failing tests** (real database, `DOMAIN = '@reset-spec.test'`)

```ts
it('forgot-password answers the same for known, unknown and rate-limited addresses', async () => {
  // all three → { sent: true }; exactly one captured email, to the known address, link = resetLink(token)
})
it('the reset link stops working after 1 hour', async () => { /* set resetPasswordExpiration in the past via db.updateOne → RESET_LINK_INVALID */ })
it('reset changes the password, redirects to /login?reset=1 and sets no cookie', async () => {
  // payload.login with new password works; next/headers cookies().set never called
})
it('reset ends the person’s other hub sessions', async () => {
  // login → token A; reset; payload.auth({ headers: Authorization: JWT A }) → user null
})
it('reset of an unverified account verifies it and clears permissions and username', async () => { … })
it('reset of a verified account keeps permissions and username', async () => { … })
it('reset refuses passwords under 8 characters', async () => { /* PASSWORD_TOO_SHORT, token still usable */ })
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement both routes.**
  - **Forgot:** validate the email shape. If `allowEmailSend(email)`, call `payload.forgotPassword({ collection: 'users', data: { email } })` in try/catch with logging. Always return `{ sent: true }`.
  - **Reset:**
    1. Look up the account first with `payload.db.findOne`, where `resetPasswordToken` equals the token and `resetPasswordExpiration` is `greater_than` now. Keep its `_verified`.
    2. Call `payload.resetPassword({ collection: 'users', data: { token, password }, overrideAccess: true })`, and discard the returned token.
    3. Call `takeOverIfUnverified` with the pre-reset row, and log if it fails.
    4. `redirect('/login?reset=1')`.
  - The pages follow the login form's layout, and the reset page reads `token` from `searchParams`.

- [ ] **Step 4: Run them.** Expected: PASS.

- [ ] **Step 5: Commit.** Message: `feat: forgot and reset password`.

---

### Task 9: End-to-end flows

**Files:**
- Modify: `tests/e2e/appPermissions.e2e.spec.ts`, `tests/e2e/crossSite.e2e.spec.ts`, `tests/e2e/frontend.e2e.spec.ts` (if it registers)
- Create: `tests/e2e/emailVerification.e2e.spec.ts`

**Interfaces:**
- Consumes: `readEmailsTo`, `linkIn` (Task 1), `seedTestUser` (Task 3)

- [ ] **Step 1: Change the existing e2e `register()` helpers.** After submitting, expect "Check your email". Then read the captured email, open its `/verify` link, press **Confirm my email**, log in on the page it lands on, and continue as before. Put this in one shared helper, `registerAndConfirm(page, signupUrl, who)`, in `tests/helpers/emails.ts`. `crossSite.e2e.spec.ts` must still click real links from `127.0.0.1`.

- [ ] **Step 2: Write `emailVerification.e2e.spec.ts`.**

```ts
test('register from an app, confirm by email, land in the app with a token', …)        // final URL on stub with token=ott_
test('the verify link opened in a different browser context still works and signs nobody in', …) // new context: confirm → /login, no hub cookie
test('an unverified login offers resend and gets no token', …)
test('forgot password → email → new password → log in → app', …)
test('a reset link cannot be used twice', …)
```

- [ ] **Step 3: Run the e2e suite.** Check port 3000 first. If the user's `conversion-century` server is on it, run `E2E_HUB_PORT=3010 pnpm test:e2e`, otherwise `pnpm test:e2e`. Expected: every spec PASSES.

- [ ] **Step 4: Run everything.** `pnpm exec tsc --noEmit && pnpm test:int`. Expected: tsc clean, and every int spec PASSES.

- [ ] **Step 5: Commit.** Message: `test(e2e): email verification and reset flows`.

---

## Not in this plan (rollout, each step needs the owner)

- Creating the Resend account and verifying the sending domain's DNS.
- Adding `RESEND_API_KEY` and `EMAIL_FROM` to Vercel.
- Rehearsing the migration on a Neon branch of the real database.
- Migrating and deploying.
- Deleting dummy accounts while keeping the owner's admin.
