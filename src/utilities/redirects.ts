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

/** Schemes a native app may never claim: web, script and local-file ones. */
const NOT_NATIVE = new Set([
  'http:',
  'https:',
  'javascript:',
  'data:',
  'file:',
  'blob:',
  'vbscript:',
  'about:',
  'ftp:',
  'ws:',
  'wss:',
  'chrome:',
  'intent:',
])

/** A base64url SHA-256 digest: what S256 PKCE puts in code_challenge. */
const S256_CHALLENGE = /^[A-Za-z0-9_-]{43}$/

function parseNative(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length === 0) return null

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }

  if (NOT_NATIVE.has(url.protocol) || url.username || url.password || url.hash) return null

  return url
}

/**
 * True for a redirect URI an app can register for its native client, like
 * `krotostone://callback`: a custom scheme, written exactly as the hub stores it, with no query.
 */
export function isNativeRedirectUri(value: unknown): value is string {
  const url = parseNative(value)

  return url !== null && url.search === '' && url.href === value
}

/** The PKCE challenge a redirect carries, if it has a valid S256 one. */
export function codeChallengeOf(redirect: string): string | null {
  let url: URL
  try {
    url = new URL(redirect)
  } catch {
    return null
  }

  const challenge = url.searchParams.get('code_challenge')
  const method = url.searchParams.get('code_challenge_method') ?? 'S256'

  return challenge && method === 'S256' && S256_CHALLENGE.test(challenge) ? challenge : null
}

/**
 * The registered form of a native app's redirect: the URI without its query. Null unless the
 * redirect carries a PKCE challenge, because another app on the phone can claim the same scheme
 * and catch the token; only the app holding the verifier can exchange it.
 */
export function nativeRedirectBase(value: unknown): string | null {
  const url = parseNative(value)
  if (!url || !codeChallengeOf(url.href)) return null

  url.search = ''

  return url.href
}
