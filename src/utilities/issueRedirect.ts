import type { User } from '@/payload-types'

import { signCentralToken } from './jwt'
import { createOtt } from './ottStore'

/**
 * Signs a central JWT for the user, stores it behind a single-use OTT,
 * and returns the redirect URL with `token=ott_xxx` set.
 * Callers must validate `redirect` with isAllowedRedirect first.
 */
export async function issueRedirect(
  user: Pick<User, 'id' | 'email' | 'roles'>,
  redirect: string,
): Promise<string> {
  const centralJwt = signCentralToken({ id: user.id, email: user.email, roles: user.roles })
  const token = await createOtt({ userId: user.id, centralJwt })

  const url = new URL(redirect)
  url.searchParams.set('token', token)

  return url.toString()
}
