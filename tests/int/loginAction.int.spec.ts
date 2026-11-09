import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

import { createFakePayload, FAKE_APP, FAKE_CALLBACK } from '../helpers/fakePayload'

const mocks = vi.hoisted(() => {
  const holder = { fake: undefined as unknown as ReturnType<typeof createFakePayload> }
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    get fake() {
      return holder.fake
    },
    set fake(value) {
      holder.fake = value
    },
    login: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('@payloadcms/next/auth', () => ({ login: mocks.login }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: vi.fn(async () => mocks.fake.payload),
}))

const APP_CALLBACK = FAKE_CALLBACK
const user = { id: 42, email: 'person@example.com', roles: ['user'] }

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    data.set(key, value)
  }
  return data
}

async function runAction(fields: Record<string, string>) {
  const { loginAction } = await import('@/app/(frontend)/login/actions')
  try {
    return { state: await loginAction({}, form(fields)), redirectedTo: undefined }
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) {
      return { state: undefined, redirectedTo: error.url }
    }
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
  mocks.fake = createFakePayload()
  mocks.login.mockReset()
  mocks.redirect.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('loginAction', () => {
  function hasPermission() {
    mocks.fake.permissions.push({ id: 1, user: 42, app: FAKE_APP.id, scopes: FAKE_APP.scopes })
  }

  it('sends a person with no permission for the app to the permission screen', async () => {
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: APP_CALLBACK,
    })

    expect(redirectedTo).toBe(`/authorize?redirect=${encodeURIComponent(APP_CALLBACK)}`)
  })

  it('logs in and redirects to the app with a single-use token when permission exists', async () => {
    hasPermission()
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: APP_CALLBACK,
    })

    expect(mocks.login).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'users',
        email: 'person@example.com',
        password: 'secret',
      }),
    )
    const target = new URL(redirectedTo as string)
    expect(target.origin + target.pathname).toBe(APP_CALLBACK)

    const { consumeOtt } = await import('@/utilities/ottStore')
    const consumed = await consumeOtt(target.searchParams.get('token') as string)
    expect(consumed?.userId).toBe(42)
  })

  it('redirects to / when there is no redirect parameter', async () => {
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { redirectedTo } = await runAction({ email: 'person@example.com', password: 'secret' })

    expect(redirectedTo).toBe('/')
  })

  it('returns a generic error when the credentials are wrong or the account is locked', async () => {
    mocks.login.mockRejectedValue(new Error('The email or password provided is incorrect.'))

    const { state, redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'wrong',
      redirect: APP_CALLBACK,
    })

    expect(state).toEqual({ error: 'Invalid email or password' })
    expect(redirectedTo).toBeUndefined()
  })

  it('rejects an allowed origin that is not a registered app', async () => {
    const { state } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: 'https://app-one-eta-three.vercel.app/callback',
    })

    expect(state).toEqual({ error: 'This sign-in link is not valid.' })
    expect(mocks.login).not.toHaveBeenCalled()
  })

  it('rejects a disallowed redirect without attempting to log in', async () => {
    const { state, redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: 'https://evil.com/callback',
    })

    expect(state).toEqual({ error: 'This sign-in link is not valid.' })
    expect(mocks.login).not.toHaveBeenCalled()
    expect(redirectedTo).toBeUndefined()
  })

  it('rejects a submission without email or password', async () => {
    const { state } = await runAction({ email: '', password: '', redirect: APP_CALLBACK })

    expect(state).toEqual({ error: 'Invalid email or password' })
    expect(mocks.login).not.toHaveBeenCalled()
  })

  it('reports a temporary error when the token store is unavailable', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    hasPermission()
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { state, redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: APP_CALLBACK,
    })

    expect(state).toEqual({ error: 'Sign-in is temporarily unavailable, please try again.' })
    expect(redirectedTo).toBeUndefined()
  })

  it('points an account from before verification to a password reset, without a token', async () => {
    // Payload's login only refuses _verified === false, so an empty flag gets this far.
    hasPermission()
    mocks.fake.verified.set(42, null)
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { state, redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'pw',
      redirect: APP_CALLBACK,
    })

    expect(redirectedTo).toBeUndefined()
    expect(state).toEqual({
      error: 'Your email hasn’t been confirmed yet. Reset your password to confirm it.',
      resetHref: '/forgot-password',
    })
  })

  describe('unverified accounts', () => {
    const HOUR = 60 * 60 * 1000

    async function unverifiedLogin(ageMs: number) {
      const { UnverifiedEmail } = await import('payload')
      mocks.fake.accounts.push({
        id: 42,
        email: 'person@example.com',
        roles: ['user'],
        _verified: false,
        createdAt: new Date(Date.now() - ageMs).toISOString(),
      })
      mocks.login.mockRejectedValue(new UnverifiedEmail({ t: undefined as never }))
      return runAction({ email: 'Person@Example.com', password: 'right', redirect: APP_CALLBACK })
    }

    it('right password, unverified, inside the window → CONFIRM_EMAIL_FIRST with resend', async () => {
      const { state } = await unverifiedLogin(HOUR)

      expect(state).toEqual({
        error: 'Confirm your email to continue. Check your inbox for the link.',
        resendEmail: 'person@example.com',
      })
    })

    it('right password, unverified, past the window → WINDOW_ENDED with sign-up link', async () => {
      const { state } = await unverifiedLogin(25 * HOUR)

      expect(state).toEqual({
        error: 'This account wasn’t confirmed within 24 hours. Register again to continue.',
        signupHref: `/signup?redirect=${encodeURIComponent(APP_CALLBACK)}`,
      })
    })

    it('wrong password on an unverified account → INVALID_CREDENTIALS', async () => {
      const { AuthenticationError } = await import('payload')
      mocks.fake.accounts.push({
        id: 42,
        email: 'person@example.com',
        roles: ['user'],
        _verified: false,
        createdAt: new Date().toISOString(),
      })
      mocks.login.mockRejectedValue(new AuthenticationError())

      const { state } = await runAction({
        email: 'person@example.com',
        password: 'wrong',
        redirect: APP_CALLBACK,
      })

      expect(state).toEqual({ error: 'Invalid email or password' })
    })
  })
})
