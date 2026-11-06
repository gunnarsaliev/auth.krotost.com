import { describe, expect, it } from 'vitest'
import type { Payload } from 'payload'
// Not exported publicly. The test must run Payload's real check, not a copy of it.
import { extractJWT } from '../../node_modules/payload/dist/auth/extractJWT.js'

import { navigationHeaders, signOutHeaders } from '@/utilities/navigationHeaders'

// The real Payload check, with a csrf list set the way payload.config.ts sets it.
const payload = {
  config: {
    auth: { jwtOrder: ['JWT', 'Bearer', 'cookie'] },
    cookiePrefix: 'payload',
    csrf: ['https://auth.krotost.com'],
  },
} as unknown as Payload

const COOKIE = { Cookie: 'payload-token=the-token' }
const readsCookie = (headers: Headers) => extractJWT({ headers, payload }) === 'the-token'
const request = (headers: Record<string, string>) => new Headers({ ...COOKIE, ...headers })

const CROSS_SITE_PAGE = {
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'cross-site',
}

describe('navigationHeaders', () => {
  it('Payload alone refuses the cookie on a page opened from another site', () => {
    expect(readsCookie(request(CROSS_SITE_PAGE))).toBe(false)
  })

  it('lets a page opened from another site read the session', () => {
    expect(readsCookie(navigationHeaders(request(CROSS_SITE_PAGE)))).toBe(true)
  })

  it('does not change the original headers', () => {
    const original = request(CROSS_SITE_PAGE)
    navigationHeaders(original)
    expect(original.get('Sec-Fetch-Site')).toBe('cross-site')
  })

  it.each([
    ['a page inside a frame', { ...CROSS_SITE_PAGE, 'Sec-Fetch-Dest': 'iframe' }],
    ['a script request', { ...CROSS_SITE_PAGE, 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors' }],
    ['a form posted from another site', { ...CROSS_SITE_PAGE, Origin: 'https://evil.example' }],
    ['a request with no browser headers', {}],
  ])('still refuses the cookie for %s', (_name, headers) => {
    expect(readsCookie(navigationHeaders(request(headers)))).toBe(false)
  })
})

describe('signOutHeaders', () => {
  it.each([
    ['a page opened from another site', CROSS_SITE_PAGE],
    ['an unlisted origin', { Origin: 'https://not-listed.example' }],
    ['no browser headers', {}],
  ])('reads the session for %s', (_name, headers) => {
    expect(readsCookie(signOutHeaders(request(headers)))).toBe(true)
  })
})
