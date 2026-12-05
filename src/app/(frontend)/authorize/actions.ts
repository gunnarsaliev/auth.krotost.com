'use server'

import config from '@payload-config'
import { headers as getHeaders } from 'next/headers'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'

import type { User } from '@/payload-types'
import {
  assertVerified,
  grantPermission,
  resolveAppRedirect,
  UnverifiedAccountError,
} from '@/utilities/appGate'
import { findAppForRedirect } from '@/utilities/apps'

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

const loginPath = (redirectParam: string) => `/login?redirect=${encodeURIComponent(redirectParam)}`

export async function allowAction(formData: FormData): Promise<void> {
  // Only the redirect comes from the form. Who is approving, and what, come from the session
  // and the registered app.
  const redirectParam = text(formData, 'redirect')
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await getHeaders() })
  const app = await findAppForRedirect(payload, redirectParam)

  // /login shows the invalid-link error, or asks for a password and comes back here.
  if (!user || !app) redirect(loginPath(redirectParam))

  let target: string
  try {
    // Checked before recording, so an unverified account can't leave permission behind.
    await assertVerified(payload, user as User)
    await grantPermission(payload, user as User, app)
    target = await resolveAppRedirect(payload, user as User, redirectParam)
  } catch (error) {
    const reason = error instanceof UnverifiedAccountError ? 'unverified' : 'unavailable'
    if (reason === 'unavailable') {
      payload.logger.error({ err: error, msg: 'Could not record permission' })
    }
    target = `/authorize?redirect=${encodeURIComponent(redirectParam)}&error=${reason}`
  }

  redirect(target)
}

export async function denyAction(formData: FormData): Promise<void> {
  const redirectParam = text(formData, 'redirect')
  const payload = await getPayload({ config })

  if (!(await findAppForRedirect(payload, redirectParam))) redirect(loginPath(redirectParam))

  const target = new URL(redirectParam)
  target.searchParams.delete('token')
  target.searchParams.delete('code_challenge')
  target.searchParams.delete('code_challenge_method')
  target.searchParams.set('error', 'access_denied')

  redirect(target.toString())
}
