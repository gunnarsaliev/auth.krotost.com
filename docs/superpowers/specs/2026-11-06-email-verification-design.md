# Hub email verification and password reset

Status: draft for the owner's approval. Each decision is marked **(owner)** or (designer's call).

## Why

Anyone can register on the hub with any email address today, and nothing proves they own it. The owner's next two projects depend on that proof: giving people admin or editor roles by email (`2026-11-06-app-roles-admin-login-design.md`), and selling API access to customers. The hub also has no way to recover a forgotten password.

Depends on the app permissions project (`2026-11-06-app-permissions-design.md`), merged to `main` but not deployed.

## Goals

1. People verify their email before they can use any app. **(owner)**
2. Emails are sent through Resend, using Payload's email adapter. **(owner)**
3. People can reset a forgotten password from the hub. **(owner)**
4. After verifying, a person who registered from an app can carry on to that app. (designer's call)

## Non-goals

- Changing your own email address. There's no account page today, and an unverified change would undo the proof, so ordinary users can't change their email at all for now. Hub admins still can. (designer's call)
- General rate limiting of login attempts. Only email sending is limited here.
- Google login.
- A scheduled job that clears expired accounts. See "Unverified accounts".
- Email templates beyond clear, plain messages with a link.

## Anti-goals

These would be a failure even if the screens work:

- An unverified account receiving a token for any app, through any route.
- A verification or reset link signing anyone in by itself.
- A mail scanner opening a link and verifying an address nobody confirmed.
- The login, resend or forgot-password forms revealing which emails have accounts to someone without the password. Sign-up already reveals this, by the owner's earlier choice.
- Someone registering another person's email and later getting into that person's account.
- Tests or local runs sending real email.
- The form allowing unlimited emails to be sent to a stranger.

## How it works for the person

**Signing up.** They register from an app or on the hub, and see "Check your email" with a way to resend. No session starts. **(owner: verify first)** Registering from an app still records permission for that app at sign-up, so no permission screen follows, as the permissions design decided. It's removed if the account is taken over (see "Unverified accounts").

**Verifying.** The link opens a hub page with a **Confirm my email** button. Pressing it verifies them and sends them to log in, carrying the app they came from, so they continue through the normal gate. It works on any device, because it holds no session. Every link stops working when the account's 24-hour window ends, counted from when the account was created, however recently the link was sent. A used or expired link explains that, and offers a new link only while the window is open. After it, the person registers again. (designer's call)

**Logging in unverified.** With the right password, they're told to verify and offered a resend, or told to register again if the 24-hour window has ended. With a wrong password, they see the usual "Invalid email or password". Payload checks in this order already.

**Forgot password.** A link on the login page asks for an email and always answers the same way, whether or not an account exists. The emailed link lasts 1 hour and opens a page to set a new password. Afterwards they log in as normal, and all their other sessions have ended. (designer's call)

**Emails say** what the link does, how long it lasts, and that the person can ignore it if they didn't ask for it.

## Rules

**The gate.** `resolveAppRedirect` refuses anyone whose `_verified` isn't exactly `true`, so this stays the single point of control and also covers a session that outlives a change. A test must prove every route, including already-signed-in and Allow. (designer's call)

**The verified flag.** Only hub admins can read or write `_verified` through the API or the panel. Payload's default lets any signed-in user write it.

**Links.**
- Built from `SERVER_URL`, never from the request's host.
- Verifying needs a button press, because mail scanners open links.
- Payload's verification tokens don't expire on their own and its `POST /api/users/verify/:id` route is public. That route must be closed or must enforce the same 24 hours, so the limit can't be bypassed.
- Reset uses Payload's `auth.forgotPassword.expiration` of 1 hour. Its operation returns a login token, which the hub page must not turn into a session.
- A `redirect` carried in a link is validated with `findAppForRedirect` when used, and dropped if invalid.

**Sending limits.** Resend and forgot-password allow one email per address per minute and five per day, using the hub's existing Redis setup, with the same in-memory fallback locally as one-time tokens. A limited request gets the same answer as any other. Payload's own `forgotPassword` request interval may cover part of this; the builder decides. (designer's call)

**If sending fails.** The account still exists, so sign-up still shows "Check your email" with Resend, and the error is logged. It doesn't report the email as taken.

## Unverified accounts

Without care, someone could register another person's address, wait for them to click a link, and then log in with the password they chose. (designer's call on all of this)

- **"Unverified" here means `_verified` is exactly `false`.** Rows with an empty flag are never deleted by this rule.
- Registering an address held by an **unverified account under 24 hours old**: "This email is waiting to be verified. Check your inbox, or reset your password to take it over." The new form's password is never applied to the old account.
- Registering an address held by an **unverified account over 24 hours old**: the old account is deleted, along with its permission rows, and the new one is created. The same applies when only the username is held by such an account.
- **Resend works only inside the 24-hour window**, so a squatter's account can't keep sending someone links indefinitely.
- **Password reset also verifies**, because it proves control of the address, and ends other sessions, so the squatter's password stops working. Payload's reset leaves `_verified` as it was, so the hub must set it.
- **When a reset verifies an unverified account, it also clears that account's permission rows and username**, because a possible squatter chose them. Apps then ask permission again, and tokens already work without a username. Only a hub admin can set a new username until there's an account page.
- **Verified accounts** behave as today: the "already have an account, log in" prompt.
- Clearing happens only at these moments, so abandoned rows can sit in the table until then. That's accepted for now.

The verification email's "ignore this if it wasn't you" wording matters here, since clicking a squatter's link is the remaining risk, and that risk ends with the 24-hour window.

## Accounts that skip the email

- The **first account**, created at `/admin`, is verified automatically by Payload.
- Accounts a **hub admin creates** in the panel get the verification email as normal, and the admin can mark one verified directly. An unverified account holding any role beyond `user` is never deleted by a stranger's sign-up. (designer's call)

## Existing accounts

The owner says all existing accounts are dummy profiles and can be deleted. **(owner)** They need handling, because existing rows have an empty flag and Payload only blocks `false`, though the gate's exact-`true` check refuses them anyway.

If every account is deleted, the next visitor to `/admin` becomes the first admin. So the owner's own admin is kept and marked verified in the same approved step, or created at `/admin` immediately afterwards if they have none. The owner names the account at that point. (designer's call) Deleting real rows needs the owner's approval at that moment, as does touching accounts 11, 12 and 34 in the test database.

## Constraints

- Never connect to, migrate or deploy against the `.env.local` database without the owner's approval.
- Tests and `pnpm dev:test` must never reach Resend. `scripts/dev-test.mjs` blanks `RESEND_API_KEY`, and tests read emails from a test adapter. e2e tests must follow the real link from the captured email.
- Without an API key, development writes emails to the console. A production deploy without one must fail loudly, not silently skip sending.
- Never log, print or commit `RESEND_API_KEY`, or log links containing tokens outside development.
- Existing tests that register and go straight into an app must change to this flow, with a helper to create verified users where the sign-up itself isn't under test.

## Rollout

1. The owner creates a Resend account and verifies a sending domain with DNS records. The sender is `office@mail.krotost.com`, on the verified `mail.krotost.com` domain. **(owner)**
2. Add `RESEND_API_KEY` and `EMAIL_FROM` to Vercel. This can be done through the Vercel Marketplace if Resend is offered there for this account.
3. Rehearse on a Neon branch of the real database, as was done for the permissions project, including sending a real email to the owner from a preview.
4. Migrate, and in the same step mark the owner's admin verified, before deploying. Payload gives no session to an account whose flag is empty, so without this the owner can't stay logged in to `/admin`. Then deploy, together with or after the permissions project. Each real migration and deploy needs the owner's separate approval.
5. Delete the dummy accounts, keeping the owner's admin, with approval. Accounts left with an empty flag are told to reset their password, which confirms the email.

## Left to the builder

- Whether Payload's own verify operation is wrapped or replaced to apply the 24-hour limit, and how resend generates a new token, since Payload has no resend operation.
- Where a link's send time is stored.
- Page layout, following the existing login and sign-up forms.
- How `email` is made read-only for non-admins.
