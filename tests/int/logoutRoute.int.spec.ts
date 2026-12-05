import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    requestHeaders: new Headers(),
    auth: vi.fn(),
    logoutOperation: vi.fn(),
    deleteCookie: vi.fn(),
    logError: vi.fn(),
    count: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ delete: mocks.deleteCookie })),
  headers: vi.fn(async () => mocks.requestHeaders),
}))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', () => ({
  createLocalReq: vi.fn(async ({ user }: { user: unknown }) => ({ user })),
  logoutOperation: mocks.logoutOperation,
  getPayload: vi.fn(async () => ({
    auth: mocks.auth,
    count: mocks.count,
    collections: { users: { slug: 'users' } },
    config: { cookiePrefix: 'payload' },
    logger: { error: mocks.logError },
  })),
}))

const APP_LOGIN = 'https://app-one-eta-three.vercel.app/login'
const person = { id: 1, collection: 'users' }

async function runLogout(query: string): Promise<string | undefined> {
  const { GET } = await import('@/app/(frontend)/logout/route')
  try {
    await GET(new Request(`https://auth.krotost.com/logout${query}`))
    return undefined
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) return error.url
    throw error
  }
}

beforeEach(() => {
  vi.stubEnv('ALLOWED_ORIGINS', 'https://auth.krotost.com,https://app-one-eta-three.vercel.app')
  vi.stubEnv('NODE_ENV', 'production')
  mocks.requestHeaders = new Headers({ Cookie: 'payload-token=the-token' })
  mocks.auth.mockReset()
  mocks.auth.mockResolvedValue({ user: person })
  mocks.logoutOperation.mockReset()
  mocks.logoutOperation.mockResolvedValue(true)
  mocks.deleteCookie.mockClear()
  mocks.logError.mockClear()
  mocks.redirect.mockClear()
  mocks.count.mockReset()
  mocks.count.mockResolvedValue({ totalDocs: 0 })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('GET /logout', () => {
  it('ends the hub session, deletes the cookie, and redirects to an allowed redirect', async () => {
    const redirectedTo = await runLogout('?redirect=' + encodeURIComponent(APP_LOGIN))

    expect(mocks.logoutOperation).toHaveBeenCalledTimes(1)
    expect(mocks.deleteCookie).toHaveBeenCalledWith('payload-token')
    expect(redirectedTo).toBe(APP_LOGIN)
  })

  it('reads the session when the browser arrives from another site', async () => {
    mocks.requestHeaders = new Headers({
      Cookie: 'payload-token=the-token',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'cross-site',
    })

    await runLogout('')

    const { headers } = mocks.auth.mock.calls[0][0] as { headers: Headers }
    expect(headers.get('Sec-Fetch-Site')).not.toBe('cross-site')
  })

  it('still deletes the cookie when there is no valid session', async () => {
    mocks.auth.mockResolvedValue({ user: null })

    expect(await runLogout('')).toBe('/login')
    expect(mocks.logoutOperation).not.toHaveBeenCalled()
    expect(mocks.deleteCookie).toHaveBeenCalledWith('payload-token')
  })

  it('still deletes the cookie and redirects when ending the session fails', async () => {
    mocks.logoutOperation.mockRejectedValue(new Error('database down'))

    expect(await runLogout('?redirect=' + encodeURIComponent(APP_LOGIN))).toBe(APP_LOGIN)
    expect(mocks.deleteCookie).toHaveBeenCalledWith('payload-token')
    expect(mocks.logError).toHaveBeenCalled()
  })

  it('falls back to /login for a disallowed redirect', async () => {
    expect(await runLogout('?redirect=' + encodeURIComponent('https://evil.com/'))).toBe('/login')
    expect(mocks.deleteCookie).toHaveBeenCalledWith('payload-token')
  })

  it("returns to a mobile app's registered redirect URI", async () => {
    mocks.count.mockResolvedValue({ totalDocs: 1 })

    expect(await runLogout('?redirect=' + encodeURIComponent('krotostone://signed-out'))).toBe(
      'krotostone://signed-out',
    )
    expect(mocks.count).toHaveBeenCalledWith({
      collection: 'apps',
      where: { 'origins.origin': { equals: 'krotostone://signed-out' } },
    })
    expect(mocks.deleteCookie).toHaveBeenCalledWith('payload-token')
  })

  it('falls back to /login for an unregistered mobile URI', async () => {
    expect(await runLogout('?redirect=' + encodeURIComponent('otherapp://callback'))).toBe('/login')
  })

  it('falls back to /login when the registration check fails', async () => {
    mocks.count.mockRejectedValue(new Error('database down'))

    expect(await runLogout('?redirect=' + encodeURIComponent('krotostone://signed-out'))).toBe(
      '/login',
    )
    expect(mocks.logError).toHaveBeenCalled()
  })
})
