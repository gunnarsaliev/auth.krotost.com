import React from 'react'

import { RESET_LINK_INVALID } from './messages'
import { ResetForm } from './ResetForm'

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>
}) {
  const { token } = await searchParams

  if (typeof token !== 'string' || !token) {
    return (
      <div className="login">
        <h1>Set a new password</h1>
        <p className="login-error" role="alert">
          {RESET_LINK_INVALID}
        </p>
        <p className="login-switch">
          <a href="/forgot-password">Send a new link</a>
        </p>
      </div>
    )
  }

  return (
    <div className="login">
      <ResetForm token={token} />
    </div>
  )
}
