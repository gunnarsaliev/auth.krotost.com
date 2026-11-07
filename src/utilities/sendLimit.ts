import { getRedis } from './redis'

const MINUTE_SECONDS = 60
const DAY_SECONDS = 86_400
const PER_DAY = 5

type Entry = { minuteUntil: number; dayCount: number; dayUntil: number }

// Next.js can load this module once per route bundle, so the Map lives on globalThis.
const globalForLimits = globalThis as typeof globalThis & { __sendLimits?: Map<string, Entry> }

function memory(): Map<string, Entry> {
  return (globalForLimits.__sendLimits ??= new Map())
}

export function __resetSendLimitsForTests(): void {
  memory().clear()
}

function allowInMemory(key: string): boolean {
  const now = Date.now()
  const entry = memory().get(key)

  if (entry && now < entry.minuteUntil) return false

  const fresh = !entry || now >= entry.dayUntil
  const next: Entry = fresh
    ? { minuteUntil: 0, dayCount: 0, dayUntil: now + DAY_SECONDS * 1000 }
    : { ...entry }
  if (next.dayCount >= PER_DAY) return false

  next.dayCount += 1
  next.minuteUntil = now + MINUTE_SECONDS * 1000
  memory().set(key, next)
  return true
}

/**
 * Whether the hub may send another email to this address now: one a minute and five a day,
 * shared by resend and forgot-password. Records the send when it allows it.
 */
export async function allowEmailSend(email: string): Promise<boolean> {
  const key = email.trim().toLowerCase()
  const redis = getRedis()

  if (!redis) return allowInMemory(key)

  const first = await redis.set(`mail:min:${key}`, 1, { nx: true, ex: MINUTE_SECONDS })
  if (first === null) return false

  const count = await redis.incr(`mail:day:${key}`)
  if (count === 1) await redis.expire(`mail:day:${key}`, DAY_SECONDS)
  return count <= PER_DAY
}
