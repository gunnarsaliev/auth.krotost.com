import config from '@payload-config'
import { getPayload } from 'payload'
import React from 'react'

import { findAppForRedirect } from '@/utilities/apps'

import { confirmEmailAction } from './actions'
import { LINK_USED_OR_EXPIRED, WINDOW_ENDED } from './messages'
import { ResendForm } from './ResendForm'

type Params = { token?: string | string[]; redirect?: string | string[]; error?: string | string[] }

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '')

/**
 * Opening the link changes nothing: mail scanners open links, so verifying takes a button press.
 */
export default async function VerifyPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams
  const token = one(params.token)
  const error = one(params.error)
  const payload = await getPayload({ config })
  const redirectParam = one(params.redirect)
  const redirectTo =
    redirectParam && (await findAppForRedirect(payload, redirectParam)) ? redirectParam : undefined

  if (error === 'expired') {
    const signup = redirectTo ? `/signup?redirect=${encodeURIComponent(redirectTo)}` : '/signup'
    return (
      <div className="login">
        <h1>Confirm your email</h1>
        <p className="login-error" role="alert">
          {WINDOW_ENDED}
        </p>
        <p className="login-switch">
          <a href={signup}>Create an account</a>
        </p>
      </div>
    )
  }

  if (error || !token) {
    return (
      <div className="login">
        <h1>Confirm your email</h1>
        <p className="login-error" role="alert">
          {LINK_USED_OR_EXPIRED}
        </p>
        <ResendForm redirectTo={redirectTo} />
      </div>
    )
  }

  return (
    <div className="login">
      <form action={confirmEmailAction} className="login-form">
        <h1>Confirm your email</h1>
        <p>Press the button to confirm this is your email address.</p>
        <input name="token" type="hidden" value={token} />
        {redirectTo && <input name="redirect" type="hidden" value={redirectTo} />}
        <button type="submit">Confirm my email</button>
      </form>
    </div>
  )
}
