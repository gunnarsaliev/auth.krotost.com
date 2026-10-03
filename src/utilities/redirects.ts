import { getAllowedOrigins } from './allowedOrigins'

/**
 * Only absolute http(s) URLs whose origin exactly matches an allowed origin pass.
 * Exact origin matching (not prefix/substring) blocks look-alike hosts and user@host tricks.
 */
export function isAllowedRedirect(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return false
  }

  if (url.username || url.password) {
    return false
  }

  return getAllowedOrigins().includes(url.origin)
}
