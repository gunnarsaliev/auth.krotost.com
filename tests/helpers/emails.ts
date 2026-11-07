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
