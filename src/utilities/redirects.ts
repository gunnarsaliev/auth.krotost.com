import { getAllowedOrigins } from './allowedOrigins'

/**
 * The origin of an absolute http(s) URL, or null for anything else. URLs with embedded
 * credentials are refused, which blocks user@host tricks.
 */
export function redirectOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return null
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null
  }

  if (url.username || url.password) {
    return null
  }

  return url.origin
}

/**
 * Exact origin matching (not prefix/substring) blocks look-alike hosts.
 */
export function isAllowedRedirect(value: unknown): value is string {
  const origin = redirectOrigin(value)

  return origin !== null && getAllowedOrigins().includes(origin)
}
