import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

import { issueRedirect } from '@/utilities/issueRedirect'
import { verifyCentralToken } from '@/utilities/jwt'
import { consumeOtt } from '@/utilities/ottStore'

const user = { id: 42, email: 'person@example.com', username: 'person_1' }
const app = { slug: 'app-one', scopes: ['email' as const, 'username' as const] }

beforeEach(() => {
  for (const name of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
  ]) {
    vi.stubEnv(name, '')
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('issueRedirect', () => {
  it('appends an ott_ token to the redirect URL', async () => {
    const target = new URL(
      await issueRedirect(user, app, 'https://app-one-eta-three.vercel.app/callback'),
    )

    expect(target.origin + target.pathname).toBe('https://app-one-eta-three.vercel.app/callback')
    expect(target.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('keeps existing query parameters', async () => {
    const target = new URL(
      await issueRedirect(
        user,
        app,
        'https://app-one-eta-three.vercel.app/callback?next=%2Fdashboard',
      ),
    )

    expect(target.searchParams.get('next')).toBe('/dashboard')
    expect(target.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('replaces a token parameter already present on the redirect', async () => {
    const target = new URL(
      await issueRedirect(
        user,
        app,
        'https://app-one-eta-three.vercel.app/callback?token=attacker',
      ),
    )

    expect(target.searchParams.getAll('token')).toHaveLength(1)
    expect(target.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('stores a central JWT for the user that can be exchanged exactly once', async () => {
    const target = new URL(
      await issueRedirect(user, app, 'https://app-one-eta-three.vercel.app/callback'),
    )
    const token = target.searchParams.get('token') as string

    const consumed = await consumeOtt(token)

    expect(consumed?.userId).toBe(42)
    expect(verifyCentralToken(consumed?.centralJwt as string)).toMatchObject({
      id: 42,
      aud: 'app-one',
      email: 'person@example.com',
      iss: 'auth.krotost.com',
    })
    expect(await consumeOtt(token)).toBeNull()
  })

  it('keeps a PKCE challenge with the token and takes it off a native redirect', async () => {
    const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
    const target = new URL(
      await issueRedirect(
        user,
        app,
        `krotostone://callback?code_challenge=${challenge}&code_challenge_method=S256`,
      ),
    )

    expect(target.href.startsWith('krotostone://callback?token=ott_')).toBe(true)
    expect(target.searchParams.has('code_challenge')).toBe(false)
    expect(target.searchParams.has('code_challenge_method')).toBe(false)
    const stored = await consumeOtt(target.searchParams.get('token')!)
    expect(stored?.codeChallenge).toBe(challenge)
  })

  it('stores no challenge for a redirect without one', async () => {
    const target = new URL(
      await issueRedirect(user, app, 'https://app-one-eta-three.vercel.app/callback'),
    )

    const stored = await consumeOtt(target.searchParams.get('token')!)
    expect(stored).not.toHaveProperty('codeChallenge')
  })
})
