import { describe, expect, it } from 'vitest'

import { isSameDatabase } from '../../scripts/devTestEnv.mjs'

const url = (host: string, db: string, password = 'pw') => `postgres://owner:${password}@${host}/${db}`

describe('isSameDatabase', () => {
  it.each([
    ['same host and path, different passwords', url('a.neon.tech', 'db', 'one'), url('a.neon.tech', 'db', 'two'), true],
    ['different host', url('a.neon.tech', 'db'), url('b.neon.tech', 'db'), false],
    ['different database name', url('a.neon.tech', 'db'), url('a.neon.tech', 'other'), false],
    ['unparseable value fails closed', 'not a url', url('a.neon.tech', 'db'), true],
  ])('%s', (_name, a, b, want) => {
    expect(isSameDatabase(a, b)).toBe(want)
  })
})

describe('BLANKED_VARS', () => {
  it('keeps dev:test away from real Redis and Resend', async () => {
    const { BLANKED_VARS } = await import('../../scripts/devTestEnv.mjs')
    expect(BLANKED_VARS).toEqual(
      expect.arrayContaining(['RESEND_API_KEY', 'KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL']),
    )
  })
})
