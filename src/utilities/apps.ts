import type { Payload } from 'payload'

import type { App } from '@/payload-types'

import { redirectOrigin } from './redirects'

/** The registered app that owns this redirect's exact origin, if any. */
export async function findAppForRedirect(payload: Payload, redirect: unknown): Promise<App | null> {
  const origin = redirectOrigin(redirect)
  if (!origin) return null

  const { docs } = await payload.find({
    collection: 'apps',
    where: { 'origins.origin': { equals: origin } },
    limit: 1,
    depth: 0,
  })

  return docs[0] ?? null
}
