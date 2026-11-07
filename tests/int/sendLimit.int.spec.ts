import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const redisMock = vi.hoisted(() => ({ set: vi.fn(), incr: vi.fn(), expire: vi.fn() }))

vi.mock('@upstash/redis', () => ({
  Redis: vi.fn(function () {
    return redisMock
  }),
}))

function setRedisEnv(on: boolean) {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '')
  vi.stubEnv('KV_REST_API_URL', on ? 'https://redis.test' : '')
  vi.stubEnv('KV_REST_API_TOKEN', on ? 'token' : '')
}

async function load() {
  vi.resetModules()
  const module = await import('@/utilities/sendLimit')
  module.__resetSendLimitsForTests()
  return module
}

beforeEach(() => {
  setRedisEnv(false)
  vi.stubEnv('NODE_ENV', 'test')
  vi.useFakeTimers()
  for (const fn of Object.values(redisMock)) fn.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('allowEmailSend (memory)', () => {
  it('allows one per minute', async () => {
    const { allowEmailSend } = await load()
    expect(await allowEmailSend('a@b.test')).toBe(true)
    expect(await allowEmailSend('a@b.test')).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(await allowEmailSend('a@b.test')).toBe(true)
  })

  it('allows five per day', async () => {
    const { allowEmailSend } = await load()
    for (let i = 0; i < 5; i++) {
      expect(await allowEmailSend('a@b.test')).toBe(true)
      vi.advanceTimersByTime(61_000)
    }
    expect(await allowEmailSend('a@b.test')).toBe(false)
    vi.advanceTimersByTime(86_400_000)
    expect(await allowEmailSend('a@b.test')).toBe(true)
  })

  it('limits case-insensitively', async () => {
    const { allowEmailSend } = await load()
    expect(await allowEmailSend(' Person@Example.com ')).toBe(true)
    expect(await allowEmailSend('person@example.com')).toBe(false)
  })

  it('keeps addresses separate', async () => {
    const { allowEmailSend } = await load()
    expect(await allowEmailSend('a@b.test')).toBe(true)
    expect(await allowEmailSend('b@b.test')).toBe(true)
  })
})

describe('allowEmailSend (Redis)', () => {
  it('uses SET NX EX 60 for the minute and INCR with a day expiry', async () => {
    setRedisEnv(true)
    redisMock.set.mockResolvedValue('OK')
    redisMock.incr.mockResolvedValue(1)
    const { allowEmailSend } = await load()

    expect(await allowEmailSend('A@b.test')).toBe(true)
    expect(redisMock.set).toHaveBeenCalledWith('mail:min:a@b.test', 1, { nx: true, ex: 60 })
    expect(redisMock.incr).toHaveBeenCalledWith('mail:day:a@b.test')
    expect(redisMock.expire).toHaveBeenCalledWith('mail:day:a@b.test', 86_400)
  })

  it('refuses inside the minute without counting the day', async () => {
    setRedisEnv(true)
    redisMock.set.mockResolvedValue(null)
    const { allowEmailSend } = await load()

    expect(await allowEmailSend('a@b.test')).toBe(false)
    expect(redisMock.incr).not.toHaveBeenCalled()
  })

  it('refuses the sixth of the day', async () => {
    setRedisEnv(true)
    redisMock.set.mockResolvedValue('OK')
    redisMock.incr.mockResolvedValue(6)
    const { allowEmailSend } = await load()

    expect(await allowEmailSend('a@b.test')).toBe(false)
    expect(redisMock.expire).not.toHaveBeenCalled()
  })
})
