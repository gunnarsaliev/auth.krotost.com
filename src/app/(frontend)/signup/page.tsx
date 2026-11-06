import config from '@payload-config'
import { headers as getHeaders } from 'next/headers.js'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import React from 'react'

import { findAppForRedirect } from '@/utilities/apps'
import { navigationHeaders } from '@/utilities/navigationHeaders'

import { INVALID_REDIRECT } from '../login/messages'
import { SignupForm } from './SignupForm'

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>
}) {
  const { redirect: redirectParam } = await searchParams
  const redirectTo = typeof redirectParam === 'string' && redirectParam ? redirectParam : undefined
  const payload = await getPayload({ config })
  const app = redirectTo ? await findAppForRedirect(payload, redirectTo) : null

  if (redirectParam !== undefined && !app) {
    return (
      <div className="login">
        <h1>Create your account</h1>
        <p className="login-error" role="alert">
          {INVALID_REDIRECT}
        </p>
      </div>
    )
  }

  const { user } = await payload.auth({ headers: navigationHeaders(await getHeaders()) })

  // Already signed in: /login sends them on with a token.
  if (user) {
    redirect(redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : '/login')
  }

  return (
    <div className="login">
      <SignupForm appName={app?.name} redirectTo={redirectTo} />
    </div>
  )
}
