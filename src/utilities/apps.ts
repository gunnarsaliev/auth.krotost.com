import type { Payload } from 'payload'

import type { App } from '@/payload-types'

import { isNativeRedirectUri, nativeRedirectBase, redirectOrigin } from './redirects'

/**
 * The registered app that owns this redirect, if any: by exact origin for a web app, or by exact
 * redirect URI for a native app (which must also carry a PKCE challenge).
 */
export async function findAppForRedirect(payload: Payload, redirect: unknown): Promise<App | null> {
  const registered = redirectOrigin(redirect) ?? nativeRedirectBase(redirect)
  if (!registered) return null

  const { docs } = await payload.find({
    collection: 'apps',
    where: { 'origins.origin': { equals: registered } },
    limit: 1,
    depth: 0,
  })

  return docs[0] ?? null
}

/**
 * True for a native app's exact registered redirect URI. Used after sign-out, which hands out no
 * token, so no PKCE challenge is needed.
 */
export async function isRegisteredNativeRedirect(
  payload: Payload,
  value: unknown,
): Promise<boolean> {
  if (!isNativeRedirectUri(value)) return false

  const { totalDocs } = await payload.count({
    collection: 'apps',
    where: { 'origins.origin': { equals: value } },
  })

  return totalDocs > 0
}
