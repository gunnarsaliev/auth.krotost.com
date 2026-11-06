import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'

const redisMock = vi.hoisted(() => ({
  set: vi.fn(),
  getdel: vi.fn(),
  constructorArgs: [] as unknown[],
}))

vi.mock('@upstash/redis', () => ({
  Redis: vi.fn(function (this: unknown, args: unknown) {
    redisMock.constructorArgs.push(args)
    return { set: redisMock.set, getdel: redisMock.getdel }
  }),
}))

function clearRedisEnv() {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '')
  vi.stubEnv('KV_REST_API_URL', '')
  vi.stubEnv('KV_REST_API_TOKEN', '')
}

async function loadStore() {
  vi.resetModules()
  return import('@/utilities/ottStore')
}

beforeEach(() => {
  clearRedisEnv()
  vi.stubEnv('NODE_ENV', 'test')
  redisMock.set.mockReset()
  redisMock.getdel.mockReset()
  redisMock.constructorArgs.length = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('OTT store (in-memory backend, no Redis configured)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('creates a token in the ott_ format and consumes it once, returning the stored payload', async () => {
    const { createOtt, consumeOtt } = await loadStore()

    const token = await createOtt({ userId: 1, centralJwt: 'jwt-value' })

    expect(token).toMatch(/^ott_[0-9a-f]{48}$/)
    expect(await consumeOtt(token)).toEqual({ userId: 1, centralJwt: 'jwt-value' })
  })

  it('returns null on a second consume attempt (single-use enforcement)', async () => {
    const { createOtt, consumeOtt } = await loadStore()

    const token = await createOtt({ userId: 1, centralJwt: 'jwt-value' })

    await consumeOtt(token)

    expect(await consumeOtt(token)).toBeNull()
  })

  it('returns null for an unknown token', async () => {
    const { consumeOtt } = await loadStore()

    expect(await consumeOtt('ott_does-not-exist')).toBeNull()
  })

  it('returns null once the token has expired (> 60s)', async () => {
    const { createOtt, consumeOtt } = await loadStore()

    const token = await createOtt({ userId: 1, centralJwt: 'jwt-value' })

    vi.advanceTimersByTime(60_001)

    expect(await consumeOtt(token)).toBeNull()
  })

  it('allows consumption at exactly the 60s boundary minus one ms', async () => {
    const { createOtt, consumeOtt } = await loadStore()

    const token = await createOtt({ userId: 1, centralJwt: 'jwt-value' })

    vi.advanceTimersByTime(59_999)

    expect(await consumeOtt(token)).toEqual({ userId: 1, centralJwt: 'jwt-value' })
  })

  it('consumes a token created by a separately loaded copy of the module', async () => {
    // Next.js can bundle the /login server action and /api/auth/exchange separately,
    // each with its own instance of this module, in the same dev server process.
    const loginBundle = await loadStore()
    const exchangeBundle = await loadStore()

    const token = await loginBundle.createOtt({ userId: 1, centralJwt: 'jwt-value' })

    expect(await exchangeBundle.consumeOtt(token)).toEqual({ userId: 1, centralJwt: 'jwt-value' })
  })

  it('does not touch Redis', async () => {
    const { createOtt, consumeOtt } = await loadStore()

    await consumeOtt(await createOtt({ userId: 1, centralJwt: 'jwt-value' }))

    expect(redisMock.constructorArgs).toHaveLength(0)
  })
})

describe('OTT store (Upstash backend)', () => {
  it.each([
    ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
  ])('connects using %s / %s', async (urlVar, tokenVar) => {
    vi.stubEnv(urlVar, 'https://example.upstash.io')
    vi.stubEnv(tokenVar, 'redis-token')
    const { createOtt } = await loadStore()

    await createOtt({ userId: 1, centralJwt: 'jwt-value' })

    expect(redisMock.constructorArgs).toEqual([
      { url: 'https://example.upstash.io', token: 'redis-token' },
    ])
  })

  it('stores the payload under ott:<token> with a 60 second expiry', async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://example.upstash.io')
    vi.stubEnv('KV_REST_API_TOKEN', 'redis-token')
    const { createOtt } = await loadStore()

    const token = await createOtt({ userId: 7, centralJwt: 'jwt-value' })

    expect(redisMock.set).toHaveBeenCalledWith(
      `ott:${token}`,
      { userId: 7, centralJwt: 'jwt-value' },
      { ex: 60 },
    )
  })

  it('consumes with an atomic GETDEL and returns the payload', async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://example.upstash.io')
    vi.stubEnv('KV_REST_API_TOKEN', 'redis-token')
    redisMock.getdel.mockResolvedValue({ userId: 7, centralJwt: 'jwt-value' })
    const { consumeOtt } = await loadStore()

    const consumed = await consumeOtt('ott_abc')

    expect(redisMock.getdel).toHaveBeenCalledWith('ott:ott_abc')
    expect(consumed).toEqual({ userId: 7, centralJwt: 'jwt-value' })
  })

  it('returns null when GETDEL finds nothing (unknown, used or expired)', async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://example.upstash.io')
    vi.stubEnv('KV_REST_API_TOKEN', 'redis-token')
    redisMock.getdel.mockResolvedValue(null)
    const { consumeOtt } = await loadStore()

    expect(await consumeOtt('ott_abc')).toBeNull()
  })

  it('propagates Redis errors instead of swallowing them', async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://example.upstash.io')
    vi.stubEnv('KV_REST_API_TOKEN', 'redis-token')
    redisMock.getdel.mockRejectedValue(new Error('connection refused'))
    const { consumeOtt } = await loadStore()

    await expect(consumeOtt('ott_abc')).rejects.toThrow('connection refused')
  })
})

describe('OTT store in production without Redis', () => {
  it('throws instead of silently falling back to memory', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { createOtt } = await loadStore()

    await expect(createOtt({ userId: 1, centralJwt: 'jwt-value' })).rejects.toThrow(
      /KV_REST_API_URL/,
    )
  })
})
