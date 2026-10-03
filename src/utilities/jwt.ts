import jwt from 'jsonwebtoken'

const ISSUER = 'auth.krotost.com'

export interface CentralJwtPayload {
  id: number | string
  email: string
  roles: string[]
  iss: string
  iat: number
  exp: number
}

export interface SignCentralTokenInput {
  id: number | string
  email: string
  roles: string[]
}

function getCentralAuthSecret(): string {
  const secret = process.env.CENTRAL_AUTH_SECRET
  if (!secret) {
    throw new Error('CENTRAL_AUTH_SECRET environment variable is not set')
  }
  return secret
}

export function signCentralToken(payload: SignCentralTokenInput): string {
  return jwt.sign(
    {
      id: payload.id,
      email: payload.email,
      roles: payload.roles,
    },
    getCentralAuthSecret(),
    {
      algorithm: 'HS256',
      issuer: ISSUER,
      expiresIn: 7200,
    },
  )
}

export function verifyCentralToken(token: string): CentralJwtPayload | null {
  try {
    const decoded = jwt.verify(token, getCentralAuthSecret(), {
      algorithms: ['HS256'],
      issuer: ISSUER,
    })

    if (typeof decoded === 'string') {
      return null
    }

    return decoded as CentralJwtPayload
  } catch {
    return null
  }
}
