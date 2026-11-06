import { randomBytes } from 'crypto'
import { Redis } from '@upstash/redis'

const OTT_TTL_SECONDS = 60
const KEY_PREFIX = 'ott:'

export interface OttPayload {
  userId: number
  centralJwt: string
}

interface OttBackend {
  set(token: string, payload: OttPayload): Promise<void>
  getdel(token: string): Promise<OttPayload | null>
}

function createRedisBackend(redis: Redis): OttBackend {
  return {
    async set(token, payload) {
      await redis.set(`${KEY_PREFIX}${token}`, payload, { ex: OTT_TTL_SECONDS })
    },
    async getdel(token) {
      // GETDEL reads and deletes atomically, so a token can never be consumed twice.
      return (await redis.getdel<OttPayload>(`${KEY_PREFIX}${token}`)) ?? null
    },
  }
}

type MemoryStore = Map<string, OttPayload & { expiresAt: number }>

// Next.js can load this module once per route bundle, so a module-level Map would not be
// shared between the /login server action and /api/auth/exchange.
const globalForOtt = globalThis as typeof globalThis & { __ottMemoryStore?: MemoryStore }

// Only used in development and tests: it is per-process, so it breaks across serverless instances.
function createMemoryBackend(): OttBackend {
  const store = (globalForOtt.__ottMemoryStore ??= new Map())

  return {
    async set(token, payload) {
      store.set(token, { ...payload, expiresAt: Date.now() + OTT_TTL_SECONDS * 1000 })
    },
    async getdel(token) {
      const entry = store.get(token)
      if (!entry) {
        return null
      }

      store.delete(token)

      if (Date.now() > entry.expiresAt) {
        return null
      }

      return { userId: entry.userId, centralJwt: entry.centralJwt }
    },
  }
}

let backend: OttBackend | undefined

function getBackend(): OttBackend {
  if (backend) {
    return backend
  }

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN

  if (url && token) {
    backend = createRedisBackend(new Redis({ url, token }))
  } else if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'OTT store requires Upstash Redis: set KV_REST_API_URL and KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)',
    )
  } else {
    backend = createMemoryBackend()
  }

  return backend
}

export async function createOtt(payload: OttPayload): Promise<string> {
  const token = `ott_${randomBytes(24).toString('hex')}`

  await getBackend().set(token, payload)

  return token
}

export async function consumeOtt(token: string): Promise<OttPayload | null> {
  return getBackend().getdel(token)
}
