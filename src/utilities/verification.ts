import { randomBytes } from 'crypto'
import type { Payload } from 'payload'

import { verificationEmail, verifyLink } from '@/email/templates'
import type { User } from '@/payload-types'

/** Every verification link and resend stops this long after the account was created. */
export const VERIFY_WINDOW_MS = 24 * 60 * 60 * 1000

export function withinWindow(user: Pick<User, 'createdAt'>, now: number = Date.now()): boolean {
  return now - Date.parse(user.createdAt) < VERIFY_WINDOW_MS
}

/** Exactly false. Accounts from before verification have an empty flag and are not "unverified" here. */
export function isUnverified(user: Pick<User, '_verified'>): boolean {
  return user._verified === false
}

/** An unverified account that a stranger's sign-up may remove: never one holding any role beyond user. */
export function isDeletableUnverified(user: Pick<User, '_verified' | 'roles'>): boolean {
  return isUnverified(user) && (user.roles ?? []).every((role) => role === 'user')
}

/**
 * Gives the account a new verification token, replacing any earlier one, and emails the link.
 * Payload has no resend operation, so the hub issues its own tokens. Throws if sending fails.
 */
export async function issueVerification(
  payload: Payload,
  user: Pick<User, 'id' | 'email'>,
  redirect?: string,
): Promise<void> {
  const token = randomBytes(32).toString('hex')

  await payload.db.updateOne({
    collection: 'users',
    id: user.id,
    data: { _verificationToken: token },
    returning: false,
  })

  const { subject, html, text } = verificationEmail(verifyLink(token, redirect))
  await payload.sendEmail({ to: user.email, subject, html, text })
}

export async function findByVerificationToken(payload: Payload, token: string): Promise<User | null> {
  if (!token) return null
  return payload.db.findOne<User>({
    collection: 'users',
    where: { _verificationToken: { equals: token } },
  })
}

export async function findUserByEmail(payload: Payload, email: string): Promise<User | null> {
  const { docs } = await payload.find({
    collection: 'users',
    where: { email: { equals: email.trim().toLowerCase() } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  return docs[0] ?? null
}

/**
 * A completed password reset proves control of the address, so it verifies the account. If the
 * account was unverified, someone else may have registered it and chosen its permissions and
 * username, so those are cleared. Apps then ask permission again.
 */
export async function verifyAfterReset(
  payload: Payload,
  user: Pick<User, 'id' | '_verified'>,
): Promise<void> {
  if (user._verified === true) return

  if (isUnverified(user)) {
    await payload.delete({ collection: 'app-permissions', where: { user: { equals: user.id } } })
    await payload.update({
      collection: 'users',
      id: user.id,
      data: { _verified: true, username: null },
    })
    return
  }

  await payload.update({ collection: 'users', id: user.id, data: { _verified: true } })
}
