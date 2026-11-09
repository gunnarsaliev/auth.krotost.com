import type { Payload } from 'payload'

import type { App, AppPermission, User } from '@/payload-types'

import { findAppForRedirect } from './apps'
import { issueRedirect } from './issueRedirect'

export class InvalidAppRedirectError extends Error {
  constructor() {
    super('Redirect does not belong to a registered app')
    this.name = 'InvalidAppRedirectError'
  }
}

export class UnverifiedAccountError extends Error {
  /**
   * True for accounts from before verification (empty flag). They were never sent a link and
   * resend won't send one, so a password reset is how they confirm.
   */
  readonly needsReset: boolean

  constructor(flag: boolean | null | undefined = false) {
    super('Account email is not verified')
    this.name = 'UnverifiedAccountError'
    this.needsReset = flag !== false
  }
}

/**
 * Throws unless the account's email is verified. Reads the account fresh, because the session's
 * user object hides the flag from its owner and can outlive a change. Empty counts as unverified.
 */
export async function assertVerified(payload: Payload, user: Pick<User, 'id'>): Promise<void> {
  const account = await payload.findByID({ collection: 'users', id: user.id, depth: 0 })
  if (account?._verified !== true) throw new UnverifiedAccountError(account?._verified)
}

async function findPermission(
  payload: Payload,
  user: Pick<User, 'id'>,
  app: Pick<App, 'id'>,
): Promise<AppPermission | undefined> {
  const { docs } = await payload.find({
    collection: 'app-permissions',
    where: { and: [{ user: { equals: user.id } }, { app: { equals: app.id } }] },
    limit: 1,
    depth: 0,
  })

  return docs[0]
}

/**
 * The only route to a token. Returns where to send the person: back to the app with a token if
 * they have given it permission, otherwise the permission screen. The token carries what the
 * app asks for now, so an app that asks for less stops receiving the rest.
 */
export async function resolveAppRedirect(
  payload: Payload,
  user: User,
  redirect: string,
): Promise<string> {
  const app = await findAppForRedirect(payload, redirect)
  if (!app) throw new InvalidAppRedirectError()

  await assertVerified(payload, user)

  const permission = await findPermission(payload, user, app)
  const covered = app.scopes.every((scope) => permission?.scopes.includes(scope))

  if (!covered) {
    return `/authorize?redirect=${encodeURIComponent(redirect)}`
  }

  return issueRedirect(user, app, redirect)
}

/** Records that this person gave the app permission for what it asks for now. */
export async function grantPermission(payload: Payload, user: User, app: App): Promise<void> {
  const update = (id: AppPermission['id']) =>
    payload.update({ collection: 'app-permissions', id, data: { scopes: app.scopes } })

  const existing = await findPermission(payload, user, app)
  if (existing) {
    await update(existing.id)
    return
  }

  try {
    await payload.create({
      collection: 'app-permissions',
      data: { user: user.id, app: app.id, scopes: app.scopes },
    })
  } catch (error) {
    // A double-click can lose the race on the unique index. The other request's row counts.
    const winner = await findPermission(payload, user, app)
    if (!winner) throw error
    await update(winner.id)
  }
}
