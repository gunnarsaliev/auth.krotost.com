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
