import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  grantPermission,
  InvalidAppRedirectError,
  resolveAppRedirect,
  UnverifiedAccountError,
} from '@/utilities/appGate'
import { verifyCentralToken } from '@/utilities/jwt'
import { consumeOtt } from '@/utilities/ottStore'
import config from '@/payload.config'
import type { App, User } from '@/payload-types'

const ORIGIN = 'https://app-gate-spec.test'
const CALLBACK = `${ORIGIN}/callback`
const SLUG = 'app-gate-spec'
const DOMAIN = '@app-gate-spec.test'

let payload: Payload
let user: User
let app: App

async function setAppScopes(scopes: App['scopes']) {
  app = await payload.update({ collection: 'apps', id: app.id, data: { scopes } })
}

async function storedToken(target: string) {
  const token = new URL(target).searchParams.get('token') as string
  const consumed = await consumeOtt(token)
  return verifyCentralToken(consumed?.centralJwt as string)
}

async function rows() {
  return payload.find({
    collection: 'app-permissions',
    where: { and: [{ user: { equals: user.id } }, { app: { equals: app.id } }] },
    depth: 0,
  })
}

async function removeSpecData() {
  await payload.delete({ collection: 'apps', where: { slug: { equals: SLUG } } })
  await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
}

describe('permission gate', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await removeSpecData()
    user = await payload.create({
      collection: 'users',
      data: {
        email: `person${DOMAIN}`,
        username: 'gate_spec_person',
        password: 'app-gate-spec-password',
        roles: ['user'],
        _verified: true,
      },
      disableVerificationEmail: true,
    })
    app = await payload.create({
      collection: 'apps',
      data: {
        name: 'Gate spec',
        slug: SLUG,
        origins: [{ origin: ORIGIN }],
        scopes: ['email', 'username'],
      },
    })
  })

  afterAll(async () => {
    await removeSpecData()
  })

  beforeEach(async () => {
    await payload.delete({
      collection: 'app-permissions',
      where: { app: { equals: app.id } },
    })
    await setAppScopes(['email', 'username'])
  })

  it('issues a token when permission covers what the app asks for', async () => {
    await grantPermission(payload, user, app)

    const target = new URL(await resolveAppRedirect(payload, user, CALLBACK))

    expect(target.origin + target.pathname).toBe(CALLBACK)
    expect(target.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('keeps existing query parameters on the redirect', async () => {
    await grantPermission(payload, user, app)

    const target = new URL(await resolveAppRedirect(payload, user, `${CALLBACK}?state=abc`))

    expect(target.searchParams.get('state')).toBe('abc')
  })

  it('sends a person with no permission to the permission screen', async () => {
    expect(await resolveAppRedirect(payload, user, CALLBACK)).toBe(
      `/authorize?redirect=${encodeURIComponent(CALLBACK)}`,
    )
  })

  it('asks again when the app now asks for more than was approved', async () => {
    await setAppScopes(['email'])
    await grantPermission(payload, user, app)
    await setAppScopes(['email', 'username'])

    expect(await resolveAppRedirect(payload, user, CALLBACK)).toBe(
      `/authorize?redirect=${encodeURIComponent(CALLBACK)}`,
    )
  })

  it.each(['https://not-registered.test/callback', 'javascript:alert(1)'])(
    'refuses the redirect %s',
    async (redirect) => {
      await expect(resolveAppRedirect(payload, user, redirect)).rejects.toBeInstanceOf(
        InvalidAppRedirectError,
      )
    },
  )

  it('puts the app and the approved information in the token, and no roles', async () => {
    await grantPermission(payload, user, app)

    const claims = await storedToken(await resolveAppRedirect(payload, user, CALLBACK))

    expect(claims).toMatchObject({
      id: user.id,
      aud: SLUG,
      scope: 'email username',
      email: `person${DOMAIN}`,
      username: 'gate_spec_person',
      iss: 'auth.krotost.com',
    })
    expect(claims).not.toHaveProperty('roles')
  })

  it('gives only what the app currently asks for, even if more was approved', async () => {
    await grantPermission(payload, user, app)
    await setAppScopes(['email'])

    const claims = await storedToken(await resolveAppRedirect(payload, user, CALLBACK))

    expect(claims?.scope).toBe('email')
    expect(claims).not.toHaveProperty('username')
  })

  it('omits username for an account that has none', async () => {
    const older = await payload.create({
      collection: 'users',
      data: {
        email: `older${DOMAIN}`,
        password: 'app-gate-spec-password',
        roles: ['user'],
        _verified: true,
      },
      disableVerificationEmail: true,
    })
    await grantPermission(payload, older, app)

    const claims = await storedToken(await resolveAppRedirect(payload, older, CALLBACK))

    expect(claims?.scope).toBe('email username')
    expect(claims?.email).toBe(`older${DOMAIN}`)
    expect(claims).not.toHaveProperty('username')
  })

  it('leaves one row with the latest scopes when granted twice', async () => {
    await setAppScopes(['email'])
    await grantPermission(payload, user, app)
    await setAppScopes(['email', 'username'])
    await grantPermission(payload, user, app)

    const { docs } = await rows()

    expect(docs).toHaveLength(1)
    expect(docs[0].scopes).toEqual(['email', 'username'])
  })

  it('leaves one row when two grants race', async () => {
    await Promise.all([grantPermission(payload, user, app), grantPermission(payload, user, app)])

    expect((await rows()).docs).toHaveLength(1)
  })

  describe('email verification', () => {
    async function account(name: string, verified: boolean | null) {
      const created = await payload.create({
        collection: 'users',
        data: { email: `${name}${DOMAIN}`, password: 'app-gate-spec-password', roles: ['user'] },
        disableVerificationEmail: true,
      })
      if (verified !== false) {
        await payload.db.updateOne({
          collection: 'users',
          id: created.id,
          data: { _verified: verified },
          returning: false,
        })
      }
      return payload.findByID({ collection: 'users', id: created.id })
    }

    it('refuses an account with _verified false', async () => {
      const unverified = await account('unverified', false)
      await grantPermission(payload, unverified, app)

      await expect(resolveAppRedirect(payload, unverified, CALLBACK)).rejects.toBeInstanceOf(
        UnverifiedAccountError,
      )
    })

    it('refuses a signed-in user whose flag is empty', async () => {
      const legacy = await account('legacy', null)
      await grantPermission(payload, legacy, app)

      await expect(resolveAppRedirect(payload, legacy, CALLBACK)).rejects.toBeInstanceOf(
        UnverifiedAccountError,
      )
    })

    it('reads the flag from the database, not the session user', async () => {
      const unverified = await account('claims-verified', false)
      await grantPermission(payload, unverified, app)

      await expect(
        resolveAppRedirect(payload, { ...unverified, _verified: true }, CALLBACK),
      ).rejects.toBeInstanceOf(UnverifiedAccountError)
    })

    it('still issues a token for a verified account', async () => {
      const verified = await account('verified', true)
      await grantPermission(payload, verified, app)

      const target = new URL(await resolveAppRedirect(payload, verified, CALLBACK))
      expect(target.searchParams.get('token')).toMatch(/^ott_/)
    })

    it('still sends invalid redirects to InvalidAppRedirectError first', async () => {
      const unverified = await account('bad-redirect', false)

      await expect(
        resolveAppRedirect(payload, unverified, 'https://not-registered.test/callback'),
      ).rejects.toBeInstanceOf(InvalidAppRedirectError)
    })
  })
})
