import type { App, User } from '@/payload-types'

import { signCentralToken } from './jwt'
import { createOtt } from './ottStore'
import { codeChallengeOf } from './redirects'

/**
 * Signs a central JWT for the user and app, stores it behind a single-use OTT, and returns
 * the redirect URL with `token=ott_xxx` set. Only the permission gate calls this: see appGate.ts.
 * A PKCE challenge on the redirect is kept with the token and taken off the URL.
 */
export async function issueRedirect(
  user: Pick<User, 'id' | 'email' | 'username'>,
  app: Pick<App, 'slug' | 'scopes'>,
  redirect: string,
): Promise<string> {
  const centralJwt = signCentralToken({
    id: user.id,
    aud: app.slug,
    scopes: app.scopes,
    email: user.email,
    username: user.username,
  })
  const codeChallenge = codeChallengeOf(redirect)
  const token = await createOtt({
    userId: user.id,
    centralJwt,
    ...(codeChallenge ? { codeChallenge } : {}),
  })

  const url = new URL(redirect)
  url.searchParams.delete('code_challenge')
  url.searchParams.delete('code_challenge_method')
  url.searchParams.set('token', token)

  return url.toString()
}
