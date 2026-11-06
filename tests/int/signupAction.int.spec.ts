import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    login: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('@payloadcms/next/auth', () => ({ login: mocks.login }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', () => ({
  getPayload: vi.fn(async () => ({ count: mocks.count, create: mocks.create })),
}))

const CALLBACK = 'https://app-one-eta-three.vercel.app/callback'
const user = { id: 42, email: 'person@example.com', roles: ['user'] }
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
  vi.stubEnv('CENTRAL_AUTH_SECRET', 'test-central-auth-secret-value-with-enough-entropy')
  for (const name of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
  ]) {
    vi.stubEnv(name, '')
  }
  mocks.login.mockReset().mockResolvedValue({ user, token: 'session' })
  mocks.count.mockReset().mockResolvedValue({ totalDocs: 1 })
  mocks.create.mockReset().mockResolvedValue(user)
  mocks.redirect.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('signupAction', () => {
  it('creates a regular user, signs them in and redirects with a single-use token', async () => {
    const { redirectedTo } = await run(valid)

    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      collection: 'users',
      data: {
        email: 'person@example.com',
        username: 'person_1',
        password: 'long-enough-password',
        roles: ['user'],
      },
    })
    expect(mocks.login).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'person@example.com', password: 'long-enough-password' }),
    )
    const url = new URL(redirectedTo as string)
    expect(url.origin + url.pathname).toBe(CALLBACK)
    expect(url.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('ignores roles sent in the form', async () => {
    await run({ ...valid, roles: 'admin' })

    expect(mocks.create.mock.calls[0][0].data.roles).toEqual(['user'])
  })

  it('stores the username in lower case', async () => {
    await run({ ...valid, username: 'Person_1' })

    expect(mocks.create.mock.calls[0][0].data.username).toBe('person_1')
  })

  it('goes to the hub home page when there is no redirect', async () => {
    const { redirect: _omit, ...fields } = valid

    expect((await run(fields)).redirectedTo).toBe('/')
  })

  it('refuses a redirect outside the allowed origins without creating an account', async () => {
    const { state } = await run({ ...valid, redirect: 'https://evil.com/callback' })

    expect(state?.error).toBe('This sign-in link is not valid.')
    expect(mocks.create).not.toHaveBeenCalled()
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
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('accepts an 8 character password', async () => {
    await run({ ...valid, password: '12345678' })

    expect(mocks.create).toHaveBeenCalledOnce()
  })

  it('refuses while the hub has no accounts, so a visitor cannot become the first admin', async () => {
    mocks.count.mockResolvedValue({ totalDocs: 0 })

    const { state } = await run(valid)

    expect(state?.error).toBeTruthy()
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it.each([
    ['email', 'An account with this email already exists.'],
    ['username', 'That username is taken.'],
  ])(
    'explains a duplicate %s and keeps what was typed, except the password',
    async (path, message) => {
      mocks.create.mockRejectedValue(uniqueError(path))

      const { state } = await run(valid)

      expect(state?.error).toBe(message)
      expect(state?.values).toEqual({ email: 'person@example.com', username: 'person_1' })
    },
  )

  it('shows a generic error when creating the account fails unexpectedly', async () => {
    mocks.create.mockRejectedValue(new Error('database down: secret detail'))

    const { state } = await run(valid)

    expect(state?.error).toBe('Sign-up is temporarily unavailable, please try again.')
  })

  it('sends the user to sign in if the account was created but sign-in failed', async () => {
    mocks.login.mockRejectedValue(new Error('nope'))

    const { redirectedTo } = await run(valid)

    expect(redirectedTo).toBe(`/login?redirect=${encodeURIComponent(CALLBACK)}`)
  })
})
