import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const ORIGINAL_ORIGINS = process.env.ALLOWED_ORIGINS
const ORIGINAL_NODE_ENV = process.env.NODE_ENV

afterEach(() => {
  process.env.ALLOWED_ORIGINS = ORIGINAL_ORIGINS
  vi.stubEnv('NODE_ENV', ORIGINAL_NODE_ENV ?? 'test')
  vi.unstubAllEnvs()
})

describe('getAllowedOrigins', () => {
  it("always includes the hub's own origin, so its own forms pass the CSRF check", async () => {
    process.env.ALLOWED_ORIGINS = 'https://app-one-eta-three.vercel.app'
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('SERVER_URL', 'https://auth.krotost.com/')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual(['https://app-one-eta-three.vercel.app', 'https://auth.krotost.com'])
  })

  it("does not repeat the hub's origin when it is already listed", async () => {
    process.env.ALLOWED_ORIGINS = 'https://auth.krotost.com'
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('SERVER_URL', 'https://auth.krotost.com')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual(['https://auth.krotost.com'])
  })

  it('ignores a SERVER_URL that is not a valid URL', async () => {
    process.env.ALLOWED_ORIGINS = 'https://auth.krotost.com'
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('SERVER_URL', 'not a url')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual(['https://auth.krotost.com'])
  })

  it('parses a comma-separated ALLOWED_ORIGINS into an array of origins', async () => {
    process.env.ALLOWED_ORIGINS = 'https://auth.krotost.com,https://auth-krotost-com.vercel.app'
    vi.stubEnv('NODE_ENV', 'production')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual([
      'https://auth.krotost.com',
      'https://auth-krotost-com.vercel.app',
    ])
  })

  it('strips trailing slashes and surrounding whitespace from each origin', async () => {
    process.env.ALLOWED_ORIGINS = ' https://auth.krotost.com/ , https://auth-krotost-com.vercel.app/// '
    vi.stubEnv('NODE_ENV', 'production')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual([
      'https://auth.krotost.com',
      'https://auth-krotost-com.vercel.app',
    ])
  })

  it('drops empty entries caused by trailing/double commas', async () => {
    process.env.ALLOWED_ORIGINS = 'https://auth.krotost.com,,'
    vi.stubEnv('NODE_ENV', 'production')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual(['https://auth.krotost.com'])
  })

  it('returns an empty array when ALLOWED_ORIGINS is unset outside development', async () => {
    delete process.env.ALLOWED_ORIGINS
    vi.stubEnv('NODE_ENV', 'production')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual([])
  })

  it('includes localhost:3000 and localhost:3001 in development, appended after configured origins', async () => {
    process.env.ALLOWED_ORIGINS = 'https://auth.krotost.com'
    vi.stubEnv('NODE_ENV', 'development')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual([
      'https://auth.krotost.com',
      'http://localhost:3000',
      'http://localhost:3001',
    ])
  })

  it('does not duplicate localhost origins if already present in ALLOWED_ORIGINS during development', async () => {
    process.env.ALLOWED_ORIGINS = 'http://localhost:3000'
    vi.stubEnv('NODE_ENV', 'development')

    const { getAllowedOrigins } = await import('@/utilities/allowedOrigins')

    expect(getAllowedOrigins()).toEqual(['http://localhost:3000', 'http://localhost:3001'])
  })
})
