import { getPayload } from 'payload'

import type { App } from '../../src/payload-types'
import config from '../../src/payload.config.js'

export async function removeApp(slug: string): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({ collection: 'apps', where: { slug: { equals: slug } } })
}

/** Registers an app, replacing any left over from an earlier run. */
export async function seedApp({
  name = 'Stub app',
  slug,
  origins,
  scopes = ['email', 'username'],
}: {
  name?: string
  slug: string
  origins: string[]
  scopes?: App['scopes']
}): Promise<App> {
  await removeApp(slug)
  const payload = await getPayload({ config })

  return payload.create({
    collection: 'apps',
    data: { name, slug, origins: origins.map((origin) => ({ origin })), scopes },
  })
}
