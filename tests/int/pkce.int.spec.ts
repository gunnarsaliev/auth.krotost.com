import { createHash, randomBytes } from 'crypto'
import { describe, expect, it } from 'vitest'

import { isVerifier, verifierMatches } from '@/utilities/pkce'
import { codeChallengeOf, isNativeRedirectUri, nativeRedirectBase } from '@/utilities/redirects'

const verifier = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')

describe('verifierMatches', () => {
  it('accepts the verifier the challenge was made from', () => {
    expect(verifierMatches(verifier, challenge)).toBe(true)
  })

  it.each([
    ['another verifier', randomBytes(32).toString('base64url')],
    ['the challenge itself', challenge.padEnd(43, 'a')],
    ['too short', 'abc'],
    ['bad characters', `${verifier}!`],
    ['not a string', 42],
    ['missing', undefined],
  ])('refuses %s', (_label, value) => {
    expect(verifierMatches(value, challenge)).toBe(false)
  })

  it('checks the RFC 7636 shape', () => {
    expect(isVerifier('a'.repeat(43))).toBe(true)
    expect(isVerifier('a'.repeat(128))).toBe(true)
    expect(isVerifier('a'.repeat(42))).toBe(false)
    expect(isVerifier('a'.repeat(129))).toBe(false)
  })
})

describe('native redirect URIs', () => {
  it.each([
    'krotostone://callback',
    'exp://192.168.1.5:8081/--/callback',
    'com.krotost.one:/callback',
  ])('registers %s', (value) => {
    expect(isNativeRedirectUri(value)).toBe(true)
  })

  it.each([
    ['a web URL', 'https://app.example.com/callback'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:text/html,hi'],
    ['a file: URL', 'file:///etc/passwd'],
    ['a query', 'krotostone://callback?x=1'],
    ['a fragment', 'krotostone://callback#x'],
    ['credentials', 'krotostone://user:pw@callback'],
    ['a form the hub would rewrite', 'KrotostOne://callback'],
    ['not a URL', 'callback'],
    ['not a string', 42],
  ])('refuses %s', (_label, value) => {
    expect(isNativeRedirectUri(value)).toBe(false)
  })
})

describe('codeChallengeOf and nativeRedirectBase', () => {
  const withChallenge = `krotostone://callback?code_challenge=${challenge}&code_challenge_method=S256`

  it('reads a valid S256 challenge', () => {
    expect(codeChallengeOf(withChallenge)).toBe(challenge)
    expect(codeChallengeOf(`krotostone://callback?code_challenge=${challenge}`)).toBe(challenge)
  })

  it.each([
    ['no challenge', 'krotostone://callback'],
    [
      'the plain method',
      `krotostone://callback?code_challenge=${challenge}&code_challenge_method=plain`,
    ],
    ['a challenge of the wrong length', 'krotostone://callback?code_challenge=short'],
  ])('finds no challenge with %s', (_label, value) => {
    expect(codeChallengeOf(value)).toBeNull()
  })

  it('gives the registered form of a native redirect with PKCE', () => {
    expect(nativeRedirectBase(withChallenge)).toBe('krotostone://callback')
    expect(nativeRedirectBase(`exp://10.0.0.2:8081/--/callback?code_challenge=${challenge}`)).toBe(
      'exp://10.0.0.2:8081/--/callback',
    )
  })

  it('refuses a native redirect without PKCE, so another app on the phone cannot use the token', () => {
    expect(nativeRedirectBase('krotostone://callback')).toBeNull()
  })

  it('never treats a web URL as native', () => {
    expect(nativeRedirectBase(`https://app.example.com/cb?code_challenge=${challenge}`)).toBeNull()
  })
})
