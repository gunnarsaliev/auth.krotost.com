import config from '@payload-config'
import { headers as getHeaders } from 'next/headers.js'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import React from 'react'

import { resolveAppRedirect, UnverifiedAccountError } from '@/utilities/appGate'
import { findAppForRedirect } from '@/utilities/apps'
import { navigationHeaders } from '@/utilities/navigationHeaders'

import { PASSWORD_RESET } from '../reset-password/messages'
import { EMAIL_CONFIRMED } from '../verify/messages'
import { LoginForm } from './LoginForm'
import { CONFIRM_EMAIL_FIRST, INVALID_REDIRECT, SIGN_IN_UNAVAILABLE } from './messages'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    redirect?: string | string[]
    verified?: string | string[]
    reset?: string | string[]
  }>
}) {
  const { redirect: redirectParam, verified, reset } = await searchParams
  const redirectTo = typeof redirectParam === 'string' && redirectParam ? redirectParam : undefined
  const payload = await getPayload({ config })
  const app = redirectTo ? await findAppForRedirect(payload, redirectTo) : null

  if (redirectParam !== undefined && !app) {
    return (
      <div className="login">
        <h1>Sign in</h1>
        <p className="login-error" role="alert">
          {INVALID_REDIRECT}
        </p>
      </div>
    )
  }

  const { user } = await payload.auth({ headers: navigationHeaders(await getHeaders()) })

  // SSO: an existing hub session skips the form.
  if (user && !redirectTo) {
    redirect('/')
  }

  if (user && redirectTo) {
    let target: string | undefined
    let error = SIGN_IN_UNAVAILABLE
    try {
      target = await resolveAppRedirect(payload, user, redirectTo)
    } catch (cause) {
      if (cause instanceof UnverifiedAccountError) error = CONFIRM_EMAIL_FIRST
      else payload.logger.error('Could not complete SSO login')
    }

    if (target) {
      redirect(target)
    }

    return (
      <div className="login">
        <LoginForm appName={app?.name} error={error} redirectTo={redirectTo} />
      </div>
    )
  }

  return (
    <div className="login">
      {verified === '1' && <p role="status">{EMAIL_CONFIRMED}</p>}
      {reset === '1' && <p role="status">{PASSWORD_RESET}</p>}
      <LoginForm appName={app?.name} redirectTo={redirectTo} />
    </div>
  )
}
