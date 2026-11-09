import { existsSync } from 'fs'
import { readdir, readFile } from 'fs/promises'
import path from 'path'

import type { CapturedEmail } from '../../src/email/capture'

/** Emails the hub captured for this address, oldest first. */
export async function readEmailsTo(dir: string, to: string): Promise<CapturedEmail[]> {
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter((file) => file.endsWith('.json')).sort()
  const emails = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(path.join(dir, file), 'utf8')) as CapturedEmail),
  )
  return emails.filter((email) => email.to.toLowerCase() === to.toLowerCase())
}

/** The first link in the email whose path is `pathname`. */
export function linkIn(email: CapturedEmail, pathname: '/verify' | '/reset-password'): string {
  for (const [, href] of email.html.matchAll(/href="([^"]+)"/g)) {
    const url = href.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    if (new URL(url).pathname === pathname) return url
  }
  throw new Error(`No ${pathname} link in email "${email.subject}" to ${email.to}`)
}

/** Where the hub under test writes captured emails. Set by tests/helpers/testEnv.ts. */
export function captureDir(): string {
  const dir = process.env.EMAIL_CAPTURE_DIR
  if (!dir) throw new Error('EMAIL_CAPTURE_DIR is not set: load tests/helpers/testEnv.ts first')
  return dir
}

/** Waits for the hub to capture an email to this address with this path's link, newest first. */
export async function waitForLink(
  to: string,
  pathname: '/verify' | '/reset-password',
  { after = 0, timeoutMs = 30_000 }: { after?: number; timeoutMs?: number } = {},
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const emails = (await readEmailsTo(captureDir(), to)).slice(after)
    for (const email of emails.reverse()) {
      try {
        return linkIn(email, pathname)
      } catch {
        // Not this email; keep looking.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`No ${pathname} email reached ${to} within ${timeoutMs} ms`)
}

/**
 * Registers on the hub's sign-up page, follows the verification link from the captured email,
 * confirms, and logs in. Leaves the page wherever logging in leads.
 */
export async function registerAndConfirm(
  page: import('@playwright/test').Page,
  signupUrl: string,
  who: { email: string; username: string; password: string },
): Promise<void> {
  const { expect } = await import('@playwright/test')

  await page.goto(signupUrl)
  await page.fill('input[name="email"]', who.email)
  await page.fill('input[name="username"]', who.username)
  await page.fill('input[name="password"]', who.password)
  await page.click('button[type="submit"]')
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()

  await page.goto(await waitForLink(who.email, '/verify'))
  await page.getByRole('button', { name: 'Confirm my email' }).click()
  await expect(page.getByText('Email confirmed. Log in to continue.')).toBeVisible()

  await page.fill('input[name="email"]', who.email)
  await page.fill('input[name="password"]', who.password)
  await page.click('button[type="submit"]')
}
