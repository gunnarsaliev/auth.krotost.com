/** True when both URLs reach the same database. Anything unreadable counts as the same, so callers refuse. */
export function isSameDatabase(a, b) {
  try {
    const first = new URL(a)
    const second = new URL(b)
    return first.hostname === second.hostname && first.pathname === second.pathname
  } catch {
    return true
  }
}

/** Blanked when running the hub against .env.test, so it never reaches real Redis or sends real email. */
export const BLANKED_VARS = [
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'KV_REST_API_READ_ONLY_TOKEN',
  'KV_URL',
  'REDIS_URL',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'RESEND_API_KEY',
]
