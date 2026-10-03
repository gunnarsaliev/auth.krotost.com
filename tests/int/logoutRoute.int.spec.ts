import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    logout: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('@payloadcms/next/auth', () => ({ logout: mocks.logout }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))

async function runLogout(query: string): Promise<string | undefined> {
  const { GET } = await import('@/app/(frontend)/logout/route')
  try {
    await GET(new Request(`https://auth.krotost.com/logout${query}`))
    return undefined
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) {
      return error.url
    }
    throw error
  }
}

beforeEach(() => {
  vi.stubEnv('ALLOWED_ORIGINS', 'https://auth.krotost.com,https://app-one-eta-three.vercel.app')
  vi.stubEnv('NODE_ENV', 'production')
  mocks.logout.mockReset()
  mocks.logout.mockResolvedValue({ success: true })
  mocks.redirect.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('GET /logout', () => {
  it('ends the hub session and redirects to an allowed redirect', async () => {
    const redirectedTo = await runLogout(
      '?redirect=' + encodeURIComponent('https://app-one-eta-three.vercel.app/login'),
    )

    expect(mocks.logout).toHaveBeenCalledTimes(1)
    expect(redirectedTo).toBe('https://app-one-eta-three.vercel.app/login')
  })

  it('still logs out but falls back to /login for a disallowed redirect', async () => {
    const redirectedTo = await runLogout('?redirect=' + encodeURIComponent('https://evil.com/'))

    expect(mocks.logout).toHaveBeenCalledTimes(1)
    expect(redirectedTo).toBe('/login')
  })

  it('falls back to /login when no redirect is given', async () => {
    expect(await runLogout('')).toBe('/login')
    expect(mocks.logout).toHaveBeenCalledTimes(1)
  })
})
