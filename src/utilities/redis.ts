import { Redis } from '@upstash/redis'

let client: Redis | null | undefined

/**
 * The hub's Upstash Redis, or null in development and tests, where callers fall back to memory.
 * Production refuses to run without it, because memory is per serverless instance.
 */
export function getRedis(): Redis | null {
  if (client !== undefined) return client

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN

  if (url && token) {
    client = new Redis({ url, token })
  } else if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'OTT store requires Upstash Redis: set KV_REST_API_URL and KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)',
    )
  } else {
    client = null
  }

  return client
}
