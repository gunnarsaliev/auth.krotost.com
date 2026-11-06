import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'crypto'
import jwt from 'jsonwebtoken'

const ISSUER = 'auth.krotost.com'

export interface CentralJwtPayload {
  id: number | string
  aud: string
  scope: string
  email?: string
  username?: string
  iss: string
  iat: number
  exp: number
}

export interface SignCentralTokenInput {
  id: number | string
  aud: string
  scopes: string[]
  email?: string
  username?: string | null
}

function getPrivateKey(): KeyObject {
  const encoded = process.env.CENTRAL_AUTH_PRIVATE_KEY
  if (!encoded) {
    throw new Error('CENTRAL_AUTH_PRIVATE_KEY environment variable is not set')
  }

  try {
    return createPrivateKey(Buffer.from(encoded, 'base64').toString())
  } catch {
    // The cause can quote the value, so it is deliberately dropped.
    throw new Error('CENTRAL_AUTH_PRIVATE_KEY is not a valid base64-encoded private key')
  }
}

function getKid(publicKey: KeyObject): string {
  return createHash('sha256')
    .update(publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64url')
}

export function signCentralToken({
  id,
  aud,
  scopes,
  email,
  username,
}: SignCentralTokenInput): string {
  const privateKey = getPrivateKey()

  return jwt.sign(
    {
      id,
      scope: scopes.join(' '),
      ...(scopes.includes('email') && email ? { email } : {}),
      ...(scopes.includes('username') && username ? { username } : {}),
    },
    privateKey,
    {
      algorithm: 'RS256',
      audience: aud,
      issuer: ISSUER,
      keyid: getKid(createPublicKey(privateKey)),
      expiresIn: 7200,
    },
  )
}

export function verifyCentralToken(
  token: string,
  { audience }: { audience?: string } = {},
): CentralJwtPayload | null {
  try {
    const decoded = jwt.verify(token, createPublicKey(getPrivateKey()), {
      algorithms: ['RS256'],
      issuer: ISSUER,
      ...(audience ? { audience } : {}),
    })

    if (typeof decoded === 'string') {
      return null
    }

    return decoded as unknown as CentralJwtPayload
  } catch {
    return null
  }
}

type PublicJwk = JsonWebKey & { kid: string }

export function getPublicJwks(): { keys: PublicJwk[] } {
  const publicKey = createPublicKey(getPrivateKey())

  return {
    keys: [
      {
        ...publicKey.export({ format: 'jwk' }),
        alg: 'RS256',
        use: 'sig',
        kid: getKid(publicKey),
      } as PublicJwk,
    ],
  }
}
