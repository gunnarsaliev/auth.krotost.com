import config from '@payload-config'
import { headers as getHeaders } from 'next/headers.js'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import React from 'react'

import type { User } from '@/payload-types'
import { resolveAppRedirect, UnverifiedAccountError } from '@/utilities/appGate'
import { findAppForRedirect } from '@/utilities/apps'
import { navigationHeaders } from '@/utilities/navigationHeaders'

import { CONFIRM_EMAIL_FIRST, INVALID_REDIRECT, SIGN_IN_UNAVAILABLE } from '../login/messages'
import { AuthorizeForm } from './AuthorizeForm'

export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[]; error?: string | string[] }>
}) {
  const { redirect: redirectParam, error } = await searchParams
  const redirectTo = typeof redirectParam === 'string' && redirectParam ? redirectParam : undefined
  const payload = await getPayload({ config })
  const app = redirectTo ? await findAppForRedirect(payload, redirectTo) : null

  if (!redirectTo || !app) {
    return (
      <div className="login">
        <h1>Give permission</h1>
        <p className="login-error" role="alert">
          {INVALID_REDIRECT}
        </p>
      </div>
    )
  }

  const { user } = await payload.auth({ headers: navigationHeaders(await getHeaders()) })
  if (!user) redirect(`/login?redirect=${encodeURIComponent(redirectTo)}`)

  // A reloaded or bookmarked page, with permission already on record, goes straight on.
  let target: string | undefined
  let unverified = error === 'unverified'
  try {
    target = await resolveAppRedirect(payload, user as User, redirectTo)
  } catch (cause) {
    if (cause instanceof UnverifiedAccountError) unverified = true
    else payload.logger.error({ err: cause, msg: 'Could not check permission' })
  }

  if (target && !target.startsWith('/authorize')) redirect(target)

  // No Allow button: an unverified account can't give permission yet.
  if (unverified) {
    return (
      <div className="login">
        <h1>Give permission</h1>
        <p className="login-error" role="alert">
          {CONFIRM_EMAIL_FIRST}
        </p>
      </div>
    )
  }

  return (
    <div className="login">
      <AuthorizeForm
        appName={app.name}
        error={error === 'unavailable' || !target ? SIGN_IN_UNAVAILABLE : undefined}
        redirectTo={redirectTo}
        scopes={app.scopes}
      />
    </div>
  )
}
