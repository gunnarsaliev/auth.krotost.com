/**
 * Payload refuses the session cookie on any request marked Sec-Fetch-Site: cross-site. That also
 * refuses a person clicking from an app to a hub page, which is how every app reaches the hub.
 *
 * Only for rendering pages: a top-level page load has no Origin and can't be read by the site that
 * started it. Never use this in a server action or any other code that changes data.
 */
export function navigationHeaders(headers: Headers): Headers {
  const opensPage =
    headers.get('Sec-Fetch-Mode') === 'navigate' && headers.get('Sec-Fetch-Dest') === 'document'

  if (!opensPage || headers.get('Origin') || headers.get('Sec-Fetch-Site') !== 'cross-site') {
    return headers
  }

  const allowed = new Headers(headers)
  allowed.set('Sec-Fetch-Site', 'same-site')
  return allowed
}

/** Signing out must work from any site. The worst a forged request can do is sign someone out. */
export function signOutHeaders(headers: Headers): Headers {
  const allowed = new Headers(headers)
  allowed.delete('Origin')
  allowed.set('Sec-Fetch-Site', 'same-origin')
  return allowed
}
