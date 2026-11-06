import config from '@payload-config'
import { headers as getHeaders } from 'next/headers.js'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'
import React from 'react'

import { isAllowedRedirect } from '@/utilities/redirects'

import { INVALID_REDIRECT } from '../login/messages'
import { SignupForm } from './SignupForm'

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>
}) {
  const { redirect: redirectParam } = await searchParams
  const redirectTo = typeof redirectParam === 'string' && redirectParam ? redirectParam : undefined

  if (redirectParam !== undefined && !isAllowedRedirect(redirectTo)) {
    return (
      <div className="login">
        <h1>Create your account</h1>
        <p className="login-error" role="alert">
          {INVALID_REDIRECT}
        </p>
      </div>
    )
  }

  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await getHeaders() })

  // Already signed in: /login sends them on with a token.
  if (user) {
    redirect(redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : '/login')
  }

  return (
    <div className="login">
      <SignupForm redirectTo={redirectTo} />
    </div>
  )
}
