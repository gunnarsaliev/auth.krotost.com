import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    login: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('@payloadcms/next/auth', () => ({ login: mocks.login }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))

const APP_CALLBACK = 'https://app-one-eta-three.vercel.app/callback'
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
  vi.stubEnv('CENTRAL_AUTH_SECRET', 'test-central-auth-secret-value-with-enough-entropy')
  for (const name of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
  ]) {
    vi.stubEnv(name, '')
  }
  mocks.login.mockReset()
  mocks.redirect.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('loginAction', () => {
  it('logs in and redirects to the allowed redirect with a single-use token', async () => {
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: APP_CALLBACK,
    })

    expect(mocks.login).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'users', email: 'person@example.com', password: 'secret' }),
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
    mocks.login.mockResolvedValue({ user, token: 'payload-session-token' })

    const { state, redirectedTo } = await runAction({
      email: 'person@example.com',
      password: 'secret',
      redirect: APP_CALLBACK,
    })

    expect(state).toEqual({ error: 'Sign-in is temporarily unavailable, please try again.' })
    expect(redirectedTo).toBeUndefined()
  })
})
