'use client'

import { useActionState } from 'react'

import { resetPasswordAction } from './actions'
import type { ResetState } from './messages'

export function ResetForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<ResetState, FormData>(resetPasswordAction, {})

  return (
    <form action={formAction} className="login-form">
      <h1>Set a new password</h1>
      {state.error && (
        <p className="login-error" role="alert">
          {state.error}
        </p>
      )}
      <label>
        New password
        <input autoComplete="new-password" minLength={8} name="password" required type="password" />
      </label>
      <input name="token" type="hidden" value={token} />
      <button disabled={pending} type="submit">
        {pending ? 'Saving…' : 'Set password'}
      </button>
      <p className="login-switch">
        <a href="/forgot-password">Send a new link</a>
      </p>
    </form>
  )
}
