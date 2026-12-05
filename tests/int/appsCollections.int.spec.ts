import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { findAppForRedirect } from '@/utilities/apps'
import config from '@/payload.config'
import type { App, User } from '@/payload-types'

const DOMAIN = '@apps-spec.test'
const SLUG = 'apps-spec-'

let payload: Payload
let member: User & { collection: 'users' }
let admin: User & { collection: 'users' }
let counter = 0

function appData(overrides: Partial<App> = {}) {
  counter += 1
  return {
    name: 'Spec app',
    slug: `${SLUG}${counter}`,
    origins: [{ origin: `https://apps-spec-${counter}.test` }],
    scopes: ['email', 'username'] as App['scopes'],
    ...overrides,
  }
}

async function removeSpecData() {
  await payload.delete({ collection: 'apps', where: { slug: { contains: SLUG } } })
  await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
}

async function seedUser(name: string, roles: User['roles']) {
  const doc = await payload.create({
    collection: 'users',
    data: { email: `${name}-${counter++}${DOMAIN}`, password: 'apps-spec-password', roles },
  })
  return { ...doc, collection: 'users' as const }
}

describe('apps and app-permissions', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await removeSpecData()
    member = await seedUser('member', ['user'])
    admin = await seedUser('admin', ['admin'])
  })

  afterAll(async () => {
    await removeSpecData()
  })

  beforeEach(async () => {
    await payload.delete({ collection: 'apps', where: { slug: { contains: SLUG } } })
  })

  describe('apps validation', () => {
    it('requires the email scope', async () => {
      await expect(
        payload.create({ collection: 'apps', data: appData({ scopes: ['username'] }) }),
      ).rejects.toThrow()
    })

    it('rejects an origin already used by another app', async () => {
      const first = await payload.create({ collection: 'apps', data: appData() })

      await expect(
        payload.create({ collection: 'apps', data: appData({ origins: first.origins }) }),
      ).rejects.toThrow()
    })

    it('lets an app be saved again with its own origin', async () => {
      const first = await payload.create({ collection: 'apps', data: appData() })

      const updated = await payload.update({
        collection: 'apps',
        id: first.id,
        data: { name: 'Renamed', origins: first.origins },
      })

      expect(updated.name).toBe('Renamed')
    })

    it.each(['https://apps-spec.test/x', 'not-a-url', 'https://apps-spec.test/'])(
      'rejects the origin %s',
      async (origin) => {
        await expect(
          payload.create({ collection: 'apps', data: appData({ origins: [{ origin }] }) }),
        ).rejects.toThrow()
      },
    )

    it('rejects a duplicate slug', async () => {
      const first = await payload.create({ collection: 'apps', data: appData() })

      await expect(
        payload.create({ collection: 'apps', data: appData({ slug: first.slug }) }),
      ).rejects.toThrow()
    })
  })

  describe('app-permissions rows', () => {
    it('allows one row per person per app', async () => {
      const app = await payload.create({ collection: 'apps', data: appData() })
      const data = { user: member.id, app: app.id, scopes: ['email'] as App['scopes'] }

      await payload.create({ collection: 'app-permissions', data })

      await expect(payload.create({ collection: 'app-permissions', data })).rejects.toThrow()
    })

    it('are removed when the app is deleted', async () => {
      const app = await payload.create({ collection: 'apps', data: appData() })
      const data = { user: member.id, app: app.id, scopes: ['email'] as App['scopes'] }
      await payload.create({ collection: 'app-permissions', data })

      await payload.delete({ collection: 'apps', id: app.id })

      const { totalDocs } = await payload.count({
        collection: 'app-permissions',
        where: { app: { equals: app.id } },
      })
      expect(totalDocs).toBe(0)
    })

    it('are removed when the user is deleted', async () => {
      const person = await seedUser('leaver', ['user'])
      const app = await payload.create({ collection: 'apps', data: appData() })
      await payload.create({
        collection: 'app-permissions',
        data: { user: person.id, app: app.id, scopes: ['email'] },
      })

      await payload.delete({ collection: 'users', id: person.id })

      const { totalDocs } = await payload.count({
        collection: 'app-permissions',
        where: { user: { equals: person.id } },
      })
      expect(totalDocs).toBe(0)
    })
  })

  describe('access', () => {
    it('stops a regular user reading or changing apps', async () => {
      const app = await payload.create({ collection: 'apps', data: appData() })
      const asMember = { overrideAccess: false, user: member }

      await expect(payload.find({ collection: 'apps', ...asMember })).rejects.toThrow()
      await expect(
        payload.create({ collection: 'apps', data: appData(), ...asMember }),
      ).rejects.toThrow()
      await expect(
        payload.update({ collection: 'apps', id: app.id, data: { name: 'x' }, ...asMember }),
      ).rejects.toThrow()
      await expect(
        payload.delete({ collection: 'apps', id: app.id, ...asMember }),
      ).rejects.toThrow()
    })

    it('lets an admin manage apps', async () => {
      const created = await payload.create({
        collection: 'apps',
        data: appData(),
        overrideAccess: false,
        user: admin,
      })

      expect(created.id).toBeDefined()
    })

    it('stops a regular user touching permission rows', async () => {
      const app = await payload.create({ collection: 'apps', data: appData() })
      const row = await payload.create({
        collection: 'app-permissions',
        data: { user: member.id, app: app.id, scopes: ['email'] },
      })
      const asMember = { overrideAccess: false, user: member }

      await expect(payload.find({ collection: 'app-permissions', ...asMember })).rejects.toThrow()
      await expect(
        payload.create({
          collection: 'app-permissions',
          data: { user: member.id, app: app.id, scopes: ['email'] },
          ...asMember,
        }),
      ).rejects.toThrow()
      await expect(
        payload.update({
          collection: 'app-permissions',
          id: row.id,
          data: { scopes: ['email', 'username'] },
          ...asMember,
        }),
      ).rejects.toThrow()
      await expect(
        payload.delete({ collection: 'app-permissions', id: row.id, ...asMember }),
      ).rejects.toThrow()
    })

    it('lets an admin read permission rows but not write them through the API', async () => {
      const app = await payload.create({ collection: 'apps', data: appData() })
      await payload.create({
        collection: 'app-permissions',
        data: { user: member.id, app: app.id, scopes: ['email'] },
      })

      const { totalDocs } = await payload.find({
        collection: 'app-permissions',
        where: { app: { equals: app.id } },
        overrideAccess: false,
        user: admin,
      })
      expect(totalDocs).toBe(1)
      await expect(
        payload.create({
          collection: 'app-permissions',
          data: { user: admin.id, app: app.id, scopes: ['email'] },
          overrideAccess: false,
          user: admin,
        }),
      ).rejects.toThrow()
    })
  })

  describe('findAppForRedirect', () => {
    it('finds the app by exact origin', async () => {
      const app = await payload.create({
        collection: 'apps',
        data: appData({ origins: [{ origin: 'https://apps-spec-find.test' }] }),
      })

      const found = await findAppForRedirect(payload, 'https://apps-spec-find.test/callback?a=1')

      expect(found?.id).toBe(app.id)
    })

    it.each([
      ['look-alike host', 'https://apps-spec-find.test.evil.com/x'],
      ['embedded credentials', 'https://user@apps-spec-find.test/x'],
      ['javascript url', 'javascript:alert(1)'],
      ['unregistered origin', 'https://apps-spec-unknown.test/x'],
      ['not a string', 42],
      ['empty', ''],
    ])('returns null for %s', async (_name, value) => {
      await payload.create({
        collection: 'apps',
        data: appData({ origins: [{ origin: 'https://apps-spec-find.test' }] }),
      })

      expect(await findAppForRedirect(payload, value)).toBeNull()
    })

    describe('a mobile app', () => {
      const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
      const uri = 'apps-spec-native://callback'

      it('can register a redirect URI next to its web origin', async () => {
        const app = await payload.create({
          collection: 'apps',
          data: appData({ origins: [{ origin: 'https://apps-spec-web.test' }, { origin: uri }] }),
        })

        expect(app.origins.map((row) => row.origin)).toEqual(['https://apps-spec-web.test', uri])
      })

      it('cannot register a URI with a query or a web path', async () => {
        for (const origin of [`${uri}?x=1`, 'https://apps-spec-web.test/callback']) {
          await expect(
            payload.create({ collection: 'apps', data: appData({ origins: [{ origin }] }) }),
          ).rejects.toThrow()
        }
      })

      it('is found by its exact URI when the redirect carries PKCE', async () => {
        const app = await payload.create({
          collection: 'apps',
          data: appData({ origins: [{ origin: uri }] }),
        })

        const found = await findAppForRedirect(payload, `${uri}?code_challenge=${challenge}`)

        expect(found?.id).toBe(app.id)
      })

      it.each([
        ['without PKCE', uri],
        ['with another path', `apps-spec-native://other?code_challenge=${challenge}`],
        ['with another scheme', `apps-spec-evil://callback?code_challenge=${challenge}`],
      ])('is not found %s', async (_label, redirect) => {
        await payload.create({ collection: 'apps', data: appData({ origins: [{ origin: uri }] }) })

        expect(await findAppForRedirect(payload, redirect)).toBeNull()
      })
    })
  })
})
