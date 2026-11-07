'use client'

import { useActionState } from 'react'

import { resendAction } from './actions'
import type { ResendState } from './messages'

/** Asks for a new verification link. Pass `email` to send for a known address without asking. */
export function ResendForm({ email, redirectTo }: { email?: string; redirectTo?: string }) {
  const [state, formAction, pending] = useActionState<ResendState, FormData>(resendAction, {})

  return (
    <form action={formAction} className="login-form">
      {state.message && <p role="status">{state.message}</p>}
      {email ? (
        <input name="email" type="hidden" value={email} />
      ) : (
        <label>
          Email
          <input autoComplete="email" name="email" required type="email" />
        </label>
      )}
      {redirectTo && <input name="redirect" type="hidden" value={redirectTo} />}
      <button disabled={pending} type="submit">
        {pending ? 'Sending…' : 'Send a new link'}
      </button>
    </form>
  )
}
