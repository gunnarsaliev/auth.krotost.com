import { describe, it, expect, beforeAll, afterAll } from 'vitest'

const ORIGINAL_SECRET = process.env.CENTRAL_AUTH_SECRET

beforeAll(() => {
  process.env.CENTRAL_AUTH_SECRET = 'test-central-auth-secret-value-with-enough-entropy'
})

afterAll(() => {
  process.env.CENTRAL_AUTH_SECRET = ORIGINAL_SECRET
})

describe('signCentralToken / verifyCentralToken', () => {
  it('signs a token and verifies it back to the original claims', async () => {
    const { signCentralToken, verifyCentralToken } = await import('@/utilities/jwt')

    const token = signCentralToken({
      id: 'user-123',
      email: 'person@example.com',
      roles: ['user'],
    })

    const decoded = verifyCentralToken(token)

    expect(decoded).not.toBeNull()
    expect(decoded?.id).toBe('user-123')
    expect(decoded?.email).toBe('person@example.com')
    expect(decoded?.roles).toEqual(['user'])
    expect(decoded?.iss).toBe('auth.krotost.com')
    expect(decoded?.iat).toEqual(expect.any(Number))
    expect(decoded?.exp).toEqual(expect.any(Number))
  })

  it('returns null when verifying a token signed with a different secret', async () => {
    const jwt = await import('jsonwebtoken')
    const { verifyCentralToken } = await import('@/utilities/jwt')

    const foreignToken = jwt.default.sign({ id: 'x', email: 'x@example.com', roles: [] }, 'wrong-secret', {
      algorithm: 'HS256',
    })

    expect(verifyCentralToken(foreignToken)).toBeNull()
  })

  it('returns null when verifying an expired token', async () => {
    const jwt = await import('jsonwebtoken')
    const { verifyCentralToken } = await import('@/utilities/jwt')

    const expiredToken = jwt.default.sign(
      { id: 'user-123', email: 'person@example.com', roles: ['user'], iss: 'auth.krotost.com' },
      process.env.CENTRAL_AUTH_SECRET as string,
      { algorithm: 'HS256', expiresIn: -10 },
    )

    expect(verifyCentralToken(expiredToken)).toBeNull()
  })

  it('returns null for a malformed token string', async () => {
    const { verifyCentralToken } = await import('@/utilities/jwt')

    expect(verifyCentralToken('not-a-valid-jwt')).toBeNull()
  })
})
