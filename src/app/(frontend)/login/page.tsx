import config from '@payload-config'
import { headers as getHeaders } from 'next/headers.js'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import React from 'react'

import { issueRedirect } from '@/utilities/issueRedirect'
import { isAllowedRedirect } from '@/utilities/redirects'

import { LoginForm } from './LoginForm'
import { INVALID_REDIRECT, SIGN_IN_UNAVAILABLE } from './messages'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>
}) {
  const { redirect: redirectParam } = await searchParams
  const redirectTo = typeof redirectParam === 'string' && redirectParam ? redirectParam : undefined

  if (redirectParam !== undefined && !isAllowedRedirect(redirectTo)) {
    return (
      <div className="login">
        <h1>Sign in</h1>
        <p className="login-error" role="alert">
          {INVALID_REDIRECT}
        </p>
      </div>
    )
  }

  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await getHeaders() })

  // SSO: an existing hub session skips the form.
  if (user && !redirectTo) {
    redirect('/')
  }

  if (user && redirectTo) {
    let target: string | undefined
    try {
      target = await issueRedirect(user, redirectTo)
    } catch {
      payload.logger.error('OTT store unavailable during SSO login')
    }

    if (target) {
      redirect(target)
    }

    return (
      <div className="login">
        <LoginForm error={SIGN_IN_UNAVAILABLE} redirectTo={redirectTo} />
      </div>
    )
  }

  return (
    <div className="login">
      <LoginForm redirectTo={redirectTo} />
    </div>
  )
}
