import { createHmac, createPublicKey, generateKeyPairSync } from 'crypto'
import jwt from 'jsonwebtoken'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getPublicJwks, signCentralToken, verifyCentralToken } from '@/utilities/jwt'

const claims = { id: 'user-123', email: 'person@example.com', roles: ['user'] }

function header(token: string) {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString())
}

function foreignKey() {
  return generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('signCentralToken / verifyCentralToken', () => {
  it('signs with RS256 and verifies back to the original claims', () => {
    const token = signCentralToken(claims)

    expect(header(token).alg).toBe('RS256')
    expect(verifyCentralToken(token)).toMatchObject({
      id: 'user-123',
      email: 'person@example.com',
      iss: 'auth.krotost.com',
      iat: expect.any(Number),
      exp: expect.any(Number),
    })
  })

  it('puts the published kid in the token header', () => {
    expect(header(signCentralToken(claims)).kid).toBe(getPublicJwks().keys[0].kid)
  })

  it('rejects an HS256 token signed with the public key as the secret', () => {
    const publicPem = createPublicKey(
      Buffer.from(process.env.CENTRAL_AUTH_PRIVATE_KEY as string, 'base64').toString(),
    ).export({ type: 'spki', format: 'pem' }) as string
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
      ...claims,
      iss: 'auth.krotost.com',
      exp: Math.floor(Date.now() / 1000) + 60,
    })}`
    const signature = createHmac('sha256', publicPem).update(unsigned).digest('base64url')

    expect(verifyCentralToken(`${unsigned}.${signature}`)).toBeNull()
  })

  it('rejects a token signed with another key', () => {
    const forged = jwt.sign(claims, foreignKey(), {
      algorithm: 'RS256',
      issuer: 'auth.krotost.com',
    })

    expect(verifyCentralToken(forged)).toBeNull()
  })

  it('rejects an expired token', () => {
    const key = Buffer.from(process.env.CENTRAL_AUTH_PRIVATE_KEY as string, 'base64').toString()
    const expired = jwt.sign(claims, key, {
      algorithm: 'RS256',
      issuer: 'auth.krotost.com',
      expiresIn: -10,
    })

    expect(verifyCentralToken(expired)).toBeNull()
  })

  it('returns null for a malformed token string', () => {
    expect(verifyCentralToken('not-a-valid-jwt')).toBeNull()
  })

  it('throws without exposing key material when the key is missing or invalid', () => {
    vi.stubEnv('CENTRAL_AUTH_PRIVATE_KEY', '')
    expect(() => signCentralToken(claims)).toThrow(/CENTRAL_AUTH_PRIVATE_KEY/)

    vi.stubEnv('CENTRAL_AUTH_PRIVATE_KEY', 'c2VjcmV0LW5vdC1hLWtleQ==')
    let message = ''
    try {
      signCentralToken(claims)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toMatch(/CENTRAL_AUTH_PRIVATE_KEY/)
    expect(message).not.toContain('c2VjcmV0LW5vdC1hLWtleQ==')
    expect(message).not.toContain('secret-not-a-key')
  })
})
