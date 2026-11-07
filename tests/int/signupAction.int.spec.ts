import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createFakePayload,
  FAKE_APP,
  FAKE_CALLBACK,
  type FakeAccount,
} from '../helpers/fakePayload'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    fake: undefined as unknown as ReturnType<typeof createFakePayload>,
    login: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('@payloadcms/next/auth', () => ({ login: mocks.login }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', () => ({ getPayload: vi.fn(async () => mocks.fake.payload) }))

const CALLBACK = FAKE_CALLBACK
const user = { id: 42, email: 'person@example.com', roles: ['user'] }
const HOUR = 60 * 60 * 1000
const PENDING =
  'This email is waiting to be verified. Check your inbox, or reset your password to take it over.'

function holder(fields: Partial<FakeAccount> & { ageMs?: number }): FakeAccount {
  const { ageMs = HOUR, ...rest } = fields
  const account: FakeAccount = {
    id: 77,
    email: 'person@example.com',
    username: 'someone_else',
    roles: ['user'],
    _verified: false,
    createdAt: new Date(Date.now() - ageMs).toISOString(),
    ...rest,
  }
  mocks.fake.accounts.push(account)
  return account
}
const valid = {
  email: 'person@example.com',
  username: 'person_1',
  password: 'long-enough-password',
  redirect: CALLBACK,
}

function uniqueError(path: string) {
  return Object.assign(new Error('The following field is invalid'), {
    data: { errors: [{ path, message: 'Value must be unique' }] },
  })
}

async function run(fields: Record<string, string>) {
  const { signupAction } = await import('@/app/(frontend)/signup/actions')
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  try {
    return { state: await signupAction({}, data), redirectedTo: undefined }
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) return { state: undefined, redirectedTo: error.url }
    throw error
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('ALLOWED_ORIGINS', 'https://auth.krotost.com,https://app-one-eta-three.vercel.app')
  vi.stubEnv('NODE_ENV', 'test')
  for (const name of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
  ]) {
    vi.stubEnv(name, '')
  }
  mocks.login.mockReset().mockResolvedValue({ user, token: 'session' })
  mocks.fake = createFakePayload()
  mocks.fake.createUser.mockResolvedValue(user)
  mocks.redirect.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('signupAction', () => {
  it('creates the account, sends a verification email, and does not sign in', async () => {
    const { state, redirectedTo } = await run(valid)

    expect(redirectedTo).toBeUndefined()
    expect(state?.checkEmail).toEqual({ email: 'person@example.com', redirect: CALLBACK })
    expect(mocks.login).not.toHaveBeenCalled()
    expect(mocks.fake.payload.create.mock.calls[0][0]).toMatchObject({
      collection: 'users',
      data: {
        email: 'person@example.com',
        username: 'person_1',
        password: 'long-enough-password',
        roles: ['user'],
      },
      disableVerificationEmail: true,
    })
    const [message] = mocks.fake.payload.sendEmail.mock.calls[0] as unknown as [{ to: string; text: string }]
    expect(message.to).toBe('person@example.com')
    expect(message.text).toContain(`redirect=${encodeURIComponent(CALLBACK)}`)
  })

  it('stores the email trimmed and in lower case', async () => {
    await run({ ...valid, email: '  Person@Example.COM ' })

    expect(mocks.fake.payload.create.mock.calls[0][0].data.email).toBe('person@example.com')
  })

  it('ignores roles sent in the form', async () => {
    await run({ ...valid, roles: 'admin' })

    expect(mocks.fake.payload.create.mock.calls[0][0].data.roles).toEqual(['user'])
  })

  it('stores the username in lower case', async () => {
    await run({ ...valid, username: 'Person_1' })

    expect(mocks.fake.payload.create.mock.calls[0][0].data.username).toBe('person_1')
  })

  it('shows check-your-email without an app when there is no redirect', async () => {
    const { redirect: _omit, ...fields } = valid

    const { state } = await run(fields)

    expect(state?.checkEmail).toEqual({ email: 'person@example.com' })
    expect(mocks.fake.permissions).toHaveLength(0)
  })

  it('refuses a redirect outside the allowed origins without creating an account', async () => {
    const { state } = await run({ ...valid, redirect: 'https://evil.com/callback' })

    expect(state?.error).toBe('This sign-in link is not valid.')
    expect(mocks.fake.payload.create).not.toHaveBeenCalled()
  })

  it.each([
    ['a missing email', { email: '' }],
    ['an email without @', { email: 'not-an-email' }],
    ['a short username', { username: 'ab' }],
    ['a long username', { username: 'a'.repeat(31) }],
    ['a username with spaces', { username: 'two words' }],
    ['a 7 character password', { password: '1234567' }],
  ])('rejects %s without creating an account', async (_name, change) => {
    const { state } = await run({ ...valid, ...change })

    expect(state?.error).toBeTruthy()
    expect(mocks.fake.payload.create).not.toHaveBeenCalled()
  })

  it('accepts an 8 character password', async () => {
    await run({ ...valid, password: '12345678' })

    expect(mocks.fake.createUser).toHaveBeenCalledOnce()
  })

  it('refuses while the hub has no accounts, so a visitor cannot become the first admin', async () => {
    mocks.fake.payload.count.mockResolvedValue({ totalDocs: 0 })

    const { state } = await run(valid)

    expect(state?.error).toBeTruthy()
    expect(mocks.fake.payload.create).not.toHaveBeenCalled()
  })

  it('records permission for the app at sign-up', async () => {
    await run(valid)

    expect(mocks.fake.permissions).toMatchObject([
      { user: 42, app: FAKE_APP.id, scopes: FAKE_APP.scopes },
    ])
  })

  it('refuses an allowed origin that is not a registered app', async () => {
    const { state } = await run({
      ...valid,
      redirect: 'https://app-one-eta-three.vercel.app/callback',
    })

    expect(state?.error).toBe('This sign-in link is not valid.')
    expect(mocks.fake.payload.create).not.toHaveBeenCalled()
  })

  it('still shows check-your-email if recording permission fails, and logs', async () => {
    mocks.fake.failPermissionWrites.value = true

    const { state } = await run(valid)

    expect(state?.checkEmail).toEqual({ email: 'person@example.com', redirect: CALLBACK })
    expect(mocks.fake.payload.logger.error).toHaveBeenCalled()
  })

  it('still shows check-your-email when sending fails', async () => {
    mocks.fake.payload.sendEmail.mockRejectedValue(new Error('Resend down'))

    const { state } = await run(valid)

    expect(state?.checkEmail).toEqual({ email: 'person@example.com', redirect: CALLBACK })
    expect(state?.error).toBeUndefined()
    expect(mocks.fake.payload.logger.error).toHaveBeenCalled()
  })

  it('an unverified holder under 24h gets PENDING_VERIFICATION and keeps its password', async () => {
    holder({ ageMs: 23 * HOUR })

    const { state } = await run(valid)

    expect(state?.error).toBe(PENDING)
    expect(state?.resetHref).toBe('/forgot-password')
    expect(mocks.fake.payload.create).not.toHaveBeenCalled()
    expect(mocks.fake.payload.delete).not.toHaveBeenCalled()
    expect(mocks.fake.payload.update).not.toHaveBeenCalled()
  })

  it('an unverified holder over 24h is deleted with its permissions, then the new account is created', async () => {
    holder({ ageMs: 25 * HOUR })
    mocks.fake.permissions.push({ id: 9, user: 77, app: FAKE_APP.id, scopes: ['email'] })

    const { state } = await run(valid)

    expect(mocks.fake.payload.delete).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'users', id: 77 }),
    )
    expect(mocks.fake.permissions.some((row) => row.user === 77)).toBe(false)
    expect(state?.checkEmail).toBeTruthy()
  })

  it('an expired unverified holder of only the username is deleted too', async () => {
    holder({ email: 'other@example.com', username: 'person_1', ageMs: 25 * HOUR })

    const { state } = await run(valid)

    expect(mocks.fake.payload.delete).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'users', id: 77 }),
    )
    expect(state?.checkEmail).toBeTruthy()
  })

  it('finds an unverified holder regardless of case', async () => {
    holder({ ageMs: HOUR })

    const { state } = await run({ ...valid, email: 'Person@Example.com ' })

    expect(state?.error).toBe(PENDING)
  })

  it.each([
    ['an empty flag', { _verified: null }],
    ['a role beyond user', { roles: ['user', 'admin'] }],
    ['a verified account', { _verified: true }],
  ])('never deletes a holder with %s', async (_name, change) => {
    holder({ ageMs: 25 * HOUR, ...change })
    mocks.fake.createUser.mockRejectedValue(uniqueError('email'))

    const { state } = await run(valid)

    expect(mocks.fake.payload.delete).not.toHaveBeenCalled()
    expect(state?.error).toBe('You already have a Krotost account. Log in to use it with App Two.')
  })

  it('asks a person with an existing email to log in, naming the app', async () => {
    mocks.fake.createUser.mockRejectedValue(uniqueError('email'))

    const { state } = await run(valid)

    expect(state?.error).toBe('You already have a Krotost account. Log in to use it with App Two.')
    expect(state?.loginHref).toBe(`/login?redirect=${encodeURIComponent(CALLBACK)}`)
    expect(state?.values).toEqual({ email: 'person@example.com', username: 'person_1' })
  })

  it('keeps the generic existing-email message when there is no app', async () => {
    mocks.fake.createUser.mockRejectedValue(uniqueError('email'))
    const { redirect: _omit, ...fields } = valid

    const { state } = await run(fields)

    expect(state?.error).toBe('An account with this email already exists.')
    expect(state?.loginHref).toBe('/login')
  })

  it('explains a duplicate username and keeps what was typed', async () => {
    mocks.fake.createUser.mockRejectedValue(uniqueError('username'))

    const { state } = await run(valid)

    expect(state?.error).toBe('That username is taken.')
    expect(state?.values).toEqual({ email: 'person@example.com', username: 'person_1' })
  })

  it('shows a generic error when creating the account fails unexpectedly', async () => {
    mocks.fake.createUser.mockRejectedValue(new Error('database down: secret detail'))

    const { state } = await run(valid)

    expect(state?.error).toBe('Sign-up is temporarily unavailable, please try again.')
  })
})
