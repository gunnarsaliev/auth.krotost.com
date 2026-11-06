import { describe, expect, it } from 'vitest'

import { GET } from '@/app/.well-known/jwks.json/route'
import { getPublicJwks } from '@/utilities/jwt'

describe('public key', () => {
  it('describes a signing key and contains no private fields', () => {
    const { keys } = getPublicJwks()

    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig', kid: expect.any(String) })
    for (const field of ['d', 'p', 'q', 'dp', 'dq', 'qi']) {
      expect(keys[0]).not.toHaveProperty(field)
    }
  })

  it('is served at /.well-known/jwks.json', async () => {
    const response = GET()

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(getPublicJwks())
  })
})
