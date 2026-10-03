import { randomBytes } from 'crypto'

const OTT_TTL_MS = 60_000

export interface OttPayload {
  userId: number
  centralJwt: string
}

interface OttEntry extends OttPayload {
  expiresAt: number
}

const store = new Map<string, OttEntry>()

export function createOtt(payload: OttPayload): string {
  const token = `ott_${randomBytes(24).toString('hex')}`

  store.set(token, {
    ...payload,
    expiresAt: Date.now() + OTT_TTL_MS,
  })

  return token
}

export function consumeOtt(token: string): OttPayload | null {
  const entry = store.get(token)

  if (!entry) {
    return null
  }

  store.delete(token)

  if (Date.now() > entry.expiresAt) {
    return null
  }

  return { userId: entry.userId, centralJwt: entry.centralJwt }
}
