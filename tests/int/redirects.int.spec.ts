import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

import { isAllowedRedirect } from '@/utilities/redirects'

beforeEach(() => {
  vi.stubEnv('ALLOWED_ORIGINS', 'https://auth.krotost.com,https://app-one-eta-three.vercel.app')
  vi.stubEnv('NODE_ENV', 'production')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('isAllowedRedirect', () => {
  it.each([
    'https://app-one-eta-three.vercel.app/callback',
    'https://app-one-eta-three.vercel.app/callback?next=%2Fdashboard',
    'https://app-one-eta-three.vercel.app',
    'https://auth.krotost.com/',
  ])('accepts %s', (url) => {
    expect(isAllowedRedirect(url)).toBe(true)
  })

  it.each([
    ['a look-alike host', 'https://app-one-eta-three.vercel.app.evil.com/callback'],
    ['a userinfo trick', 'https://app-one-eta-three.vercel.app@evil.com/callback'],
    ['credentials on an allowed host', 'https://user:pass@app-one-eta-three.vercel.app/callback'],
    ['a protocol-relative URL', '//evil.com/callback'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['http when only https is allowed', 'http://app-one-eta-three.vercel.app/callback'],
    ['a different port', 'https://app-one-eta-three.vercel.app:8443/callback'],
    ['an unknown origin', 'https://evil.com/callback'],
    ['a relative path', '/callback'],
    ['a malformed string', 'not a url'],
    ['an empty string', ''],
  ])('rejects %s', (_label, url) => {
    expect(isAllowedRedirect(url)).toBe(false)
  })

  it.each([undefined, null, 42, ['https://app-one-eta-three.vercel.app/callback']])(
    'rejects the non-string value %j',
    (value) => {
      expect(isAllowedRedirect(value)).toBe(false)
    },
  )
})
