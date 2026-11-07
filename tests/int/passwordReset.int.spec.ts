// @vitest-environment node
// jose signs Payload's session tokens and rejects jsdom's Uint8Array.
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { capturedEmails, clearCapturedEmails } from '@/email/capture'
import { resetLink } from '@/email/templates'
import config from '@/payload.config'
import type { User } from '@/payload-types'
import { __resetSendLimitsForTests } from '@/utilities/sendLimit'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    cookieSet: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ set: mocks.cookieSet, get: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}))

const DOMAIN = '@reset-spec.test'
const OLD = 'reset-spec-old-password'
const NEW = 'reset-spec-new-password'
const RESET_SENT =
  'If an account exists for that address, we’ve sent a link to reset the password. It lasts 1 hour.'
const RESET_LINK_INVALID = 'This reset link has already been used or has expired.'

let payload: Payload
let counter = 0
let appId: number

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

async function outcome(run: () => Promise<unknown>) {
  try {
    return { state: await run(), redirectedTo: undefined }
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) return { state: undefined, redirectedTo: error.url }
    throw error
  }
}

async function account(verified: boolean | null): Promise<User> {
  counter += 1
  const user = await payload.create({
    collection: 'users',
    data: {
      email: `person${counter}${DOMAIN}`,
      username: `reset_spec_${counter}`,
      password: OLD,
      roles: ['user'],
    },
    disableVerificationEmail: true,
  })
  if (verified !== false) {
    await payload.db.updateOne({
      collection: 'users',
      id: user.id,
      data: { _verified: verified },
      returning: false,
    })
  }
  return payload.findByID({ collection: 'users', id: user.id })
}

async function row(id: number): Promise<User> {
  return (await payload.db.findOne<User>({ collection: 'users', where: { id: { equals: id } } })) as User
}

async function forgot(email: string) {
  const { forgotPasswordAction } = await import('@/app/(frontend)/forgot-password/actions')
  return forgotPasswordAction({}, form({ email }))
}

async function requestToken(user: User): Promise<string> {
  await forgot(user.email)
  return (await row(user.id)).resetPasswordToken as string
}

async function reset(token: string, password = NEW) {
  const { resetPasswordAction } = await import('@/app/(frontend)/reset-password/actions')
  return outcome(() => resetPasswordAction({}, form({ token, password })))
}

async function permissionCount(id: number): Promise<number> {
  const { totalDocs } = await payload.count({
    collection: 'app-permissions',
    where: { user: { equals: id } },
  })
  return totalDocs
}

describe('forgot and reset password', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
    await payload.delete({ collection: 'apps', where: { slug: { equals: 'reset-spec' } } })
    appId = (
      await payload.create({
        collection: 'apps',
        data: {
          name: 'Reset spec',
          slug: 'reset-spec',
          origins: [{ origin: 'https://reset-spec.test' }],
          scopes: ['email'],
        },
      })
    ).id
  })
  afterAll(async () => {
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
    await payload.delete({ collection: 'apps', where: { slug: { equals: 'reset-spec' } } })
  })
  beforeEach(() => {
    clearCapturedEmails()
    __resetSendLimitsForTests()
    mocks.cookieSet.mockClear()
  })

  it('forgot-password answers the same for known, unknown and rate-limited addresses', async () => {
    const user = await account(true)

    expect(await forgot(user.email)).toEqual({ message: RESET_SENT })
    expect(await forgot(`nobody${DOMAIN}`)).toEqual({ message: RESET_SENT })
    expect(await forgot(user.email.toUpperCase())).toEqual({ message: RESET_SENT })

    const sent = capturedEmails().filter((email) => email.to.endsWith(DOMAIN))
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe(user.email)
    expect(sent[0].subject).toBe('Reset your Krotost password')
    expect(sent[0].html).toContain(resetLink((await row(user.id)).resetPasswordToken as string))
  })

  it('the reset link stops working after 1 hour', async () => {
    const user = await account(true)
    const token = await requestToken(user)
    const expiry = Date.parse((await row(user.id)).resetPasswordExpiration as string)
    expect(expiry - Date.now()).toBeGreaterThan(59 * 60 * 1000)
    expect(expiry - Date.now()).toBeLessThanOrEqual(60 * 60 * 1000)

    await payload.db.updateOne({
      collection: 'users',
      id: user.id,
      data: { resetPasswordExpiration: new Date(Date.now() - 1000).toISOString() },
      returning: false,
    })

    expect((await reset(token)).state).toEqual({ error: RESET_LINK_INVALID })
  })

  it('reset changes the password, redirects to /login?reset=1 and sets no cookie', async () => {
    const user = await account(true)
    const token = await requestToken(user)

    expect((await reset(token)).redirectedTo).toBe('/login?reset=1')
    await expect(
      payload.login({ collection: 'users', data: { email: user.email, password: NEW } }),
    ).resolves.toBeTruthy()
    expect(mocks.cookieSet).not.toHaveBeenCalled()
  })

  it('a reset link cannot be used twice', async () => {
    const user = await account(true)
    const token = await requestToken(user)
    await reset(token)

    expect((await reset(token, 'another-new-password')).state).toEqual({ error: RESET_LINK_INVALID })
  })

  it('reset ends the person’s other hub sessions', async () => {
    const user = await account(true)
    const { token: session } = await payload.login({
      collection: 'users',
      data: { email: user.email, password: OLD },
    })
    const before = await payload.auth({ headers: new Headers({ Authorization: `JWT ${session}` }) })
    expect(before.user?.id).toBe(user.id)

    await reset(await requestToken(user))

    const after = await payload.auth({ headers: new Headers({ Authorization: `JWT ${session}` }) })
    expect(after.user).toBeNull()
  })

  it('reset of an unverified account verifies it and clears permissions and username', async () => {
    const user = await account(false)
    await payload.create({
      collection: 'app-permissions',
      data: { user: user.id, app: appId, scopes: ['email'] },
    })

    await reset(await requestToken(user))

    const after = await row(user.id)
    expect(after._verified).toBe(true)
    expect(after.username).toBeFalsy()
    expect(after._verificationToken).toBeFalsy()
    expect(await permissionCount(user.id)).toBe(0)
  })

  it('reset of a verified account keeps permissions and username', async () => {
    const user = await account(true)
    await payload.create({
      collection: 'app-permissions',
      data: { user: user.id, app: appId, scopes: ['email'] },
    })

    await reset(await requestToken(user))

    const after = await row(user.id)
    expect(after.username).toBe(user.username)
    expect(await permissionCount(user.id)).toBe(1)
  })

  it('reset of an account with an empty flag verifies it but keeps its permissions', async () => {
    const user = await account(null)
    await payload.create({
      collection: 'app-permissions',
      data: { user: user.id, app: appId, scopes: ['email'] },
    })

    await reset(await requestToken(user))

    const after = await row(user.id)
    expect(after._verified).toBe(true)
    expect(after.username).toBe(user.username)
    expect(await permissionCount(user.id)).toBe(1)
  })

  it('reset refuses passwords under 8 characters', async () => {
    const user = await account(true)
    const token = await requestToken(user)

    expect((await reset(token, '1234567')).state).toEqual({
      error: 'Password must be at least 8 characters.',
    })
    expect((await reset(token)).redirectedTo).toBe('/login?reset=1')
  })
})
