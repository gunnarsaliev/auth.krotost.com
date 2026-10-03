import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'

describe('OTT store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('creates a token in the ott_ format and consumes it once, returning the stored payload', async () => {
    const { createOtt, consumeOtt } = await import('@/utilities/ottStore')

    const token = createOtt({ userId: 1, centralJwt: 'jwt-value' })

    expect(token).toMatch(/^ott_/)

    const consumed = consumeOtt(token)
    expect(consumed).toEqual({ userId: 1, centralJwt: 'jwt-value' })
  })

  it('returns null on a second consume attempt (single-use enforcement)', async () => {
    const { createOtt, consumeOtt } = await import('@/utilities/ottStore')

    const token = createOtt({ userId: 1, centralJwt: 'jwt-value' })

    consumeOtt(token)
    const secondAttempt = consumeOtt(token)

    expect(secondAttempt).toBeNull()
  })

  it('returns null for an unknown token', async () => {
    const { consumeOtt } = await import('@/utilities/ottStore')

    expect(consumeOtt('ott_does-not-exist')).toBeNull()
  })

  it('returns null once the token has expired (> 60s)', async () => {
    const { createOtt, consumeOtt } = await import('@/utilities/ottStore')

    const token = createOtt({ userId: 1, centralJwt: 'jwt-value' })

    vi.advanceTimersByTime(60_001)

    expect(consumeOtt(token)).toBeNull()
  })

  it('allows consumption at exactly the 60s boundary minus one ms', async () => {
    const { createOtt, consumeOtt } = await import('@/utilities/ottStore')

    const token = createOtt({ userId: 1, centralJwt: 'jwt-value' })

    vi.advanceTimersByTime(59_999)

    expect(consumeOtt(token)).toEqual({ userId: 1, centralJwt: 'jwt-value' })
  })
})
