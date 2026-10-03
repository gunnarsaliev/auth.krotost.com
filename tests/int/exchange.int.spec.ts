import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { PayloadRequest } from 'payload'

const ORIGINAL_SECRET = process.env.CENTRAL_AUTH_SECRET

beforeEach(() => {
  process.env.CENTRAL_AUTH_SECRET = 'test-central-auth-secret-value-with-enough-entropy'
  for (const name of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
  ]) {
    vi.stubEnv(name, '')
  }
  vi.useFakeTimers()
})

afterEach(() => {
  process.env.CENTRAL_AUTH_SECRET = ORIGINAL_SECRET
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

function makeRequest(body: unknown): PayloadRequest {
  return {
    json: async () => body,
  } as unknown as PayloadRequest
}

describe('POST /auth/exchange', () => {
  it('returns 400 when token is missing from the body', async () => {
    const { exchangeEndpoint } = await import('@/endpoints/exchange')

    const res = await exchangeEndpoint.handler(makeRequest({}))

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json).toEqual({ success: false, error: 'Invalid or expired exchange token' })
  })

  it('returns 400 for a token that does not exist in the store', async () => {
    const { exchangeEndpoint } = await import('@/endpoints/exchange')

    const res = await exchangeEndpoint.handler(makeRequest({ token: 'ott_unknown' }))

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json).toEqual({ success: false, error: 'Invalid or expired exchange token' })
  })

  it('exchanges a valid token for the stored central JWT', async () => {
    const { exchangeEndpoint } = await import('@/endpoints/exchange')
    const { createOtt } = await import('@/utilities/ottStore')

    const token = await createOtt({ userId: 1, centralJwt: 'signed-jwt-value' })

    const res = await exchangeEndpoint.handler(makeRequest({ token }))

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json).toEqual({ success: true, token: 'signed-jwt-value' })
  })

  it('rejects a second exchange attempt with the same token (replay protection)', async () => {
    const { exchangeEndpoint } = await import('@/endpoints/exchange')
    const { createOtt } = await import('@/utilities/ottStore')

    const token = await createOtt({ userId: 1, centralJwt: 'signed-jwt-value' })

    await exchangeEndpoint.handler(makeRequest({ token }))
    const secondRes = await exchangeEndpoint.handler(makeRequest({ token }))

    expect(secondRes.status).toBe(400)
    const json = await secondRes.json()
    expect(json).toEqual({ success: false, error: 'Invalid or expired exchange token' })
  })

  it('rejects an expired token (> 60s)', async () => {
    const { exchangeEndpoint } = await import('@/endpoints/exchange')
    const { createOtt } = await import('@/utilities/ottStore')

    const token = await createOtt({ userId: 1, centralJwt: 'signed-jwt-value' })

    vi.advanceTimersByTime(60_001)

    const res = await exchangeEndpoint.handler(makeRequest({ token }))

    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json).toEqual({ success: false, error: 'Invalid or expired exchange token' })
  })

  it('returns 500 when the token store is unavailable', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.resetModules()
    const { exchangeEndpoint } = await import('@/endpoints/exchange')

    const res = await exchangeEndpoint.handler(makeRequest({ token: 'ott_abc' }))

    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json).toEqual({ success: false, error: 'Exchange unavailable' })
  })
})
