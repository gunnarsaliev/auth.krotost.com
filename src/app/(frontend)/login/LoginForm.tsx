'use client'

import { useActionState } from 'react'

import { loginAction } from './actions'
import type { LoginState } from './messages'

export function LoginForm({
  appName,
  redirectTo,
  error,
}: {
  appName?: string
  redirectTo?: string
  error?: string
}) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, { error })

  return (
    <form action={formAction} className="login-form">
      <h1>{appName ? `Log in to ${appName}` : 'Sign in'}</h1>
      {state.error && (
        <p className="login-error" role="alert">
          {state.error}
        </p>
      )}
      <label>
        Email
        <input autoComplete="email" name="email" required type="email" />
      </label>
      <label>
        Password
        <input autoComplete="current-password" name="password" required type="password" />
      </label>
      {redirectTo && <input name="redirect" type="hidden" value={redirectTo} />}
      <button disabled={pending} type="submit">
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="login-switch">
        New here?{' '}
        <a href={redirectTo ? `/signup?redirect=${encodeURIComponent(redirectTo)}` : '/signup'}>
          Create an account
        </a>
      </p>
    </form>
  )
}
