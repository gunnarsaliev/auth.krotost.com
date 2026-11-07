'use client'

import { useActionState } from 'react'

import type { ForgotState } from '../reset-password/messages'
import { forgotPasswordAction } from './actions'

export function ForgotForm() {
  const [state, formAction, pending] = useActionState<ForgotState, FormData>(
    forgotPasswordAction,
    {},
  )

  return (
    <form action={formAction} className="login-form">
      <h1>Reset your password</h1>
      {state.message ? (
        <p role="status">{state.message}</p>
      ) : (
        <p>Enter your email and we&apos;ll send you a link to set a new password.</p>
      )}
      <label>
        Email
        <input autoComplete="email" name="email" required type="email" />
      </label>
      <button disabled={pending} type="submit">
        {pending ? 'Sending…' : 'Send reset link'}
      </button>
      <p className="login-switch">
        <a href="/login">Back to sign in</a>
      </p>
    </form>
  )
}
