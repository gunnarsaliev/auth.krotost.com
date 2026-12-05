import { createHash, timingSafeEqual } from 'crypto'

/** RFC 7636: 43 to 128 unreserved characters. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/

export function isVerifier(value: unknown): value is string {
  return typeof value === 'string' && VERIFIER.test(value)
}

/** True when the verifier hashes (S256) to the challenge stored with the token. */
export function verifierMatches(verifier: unknown, challenge: string): boolean {
  if (!isVerifier(verifier)) return false

  const actual = Buffer.from(createHash('sha256').update(verifier).digest('base64url'))
  const expected = Buffer.from(challenge)

  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
