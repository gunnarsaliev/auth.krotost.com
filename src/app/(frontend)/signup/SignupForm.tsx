'use client'

import { useActionState } from 'react'

import { ResendForm } from '../verify/ResendForm'
import { signupAction } from './actions'
import type { SignupState } from './messages'

export function SignupForm({ appName, redirectTo }: { appName?: string; redirectTo?: string }) {
  const [state, formAction, pending] = useActionState<SignupState, FormData>(signupAction, {})

  if (state.checkEmail) {
    return (
      <div className="login-form">
        <h1>Check your email</h1>
        <p>
          We sent a link to <strong>{state.checkEmail.email}</strong>. Open it to confirm your
          email. The link works for 24 hours.
        </p>
        <p>Didn&apos;t get it? Check your spam folder, or send a new one.</p>
        <ResendForm email={state.checkEmail.email} redirectTo={state.checkEmail.redirect} />
      </div>
    )
  }

  return (
    <form action={formAction} className="login-form">
      <h1>{appName ? `Create your account for ${appName}` : 'Create your account'}</h1>
      {state.error && (
        <p className="login-error" role="alert">
          {state.error} {state.loginHref && <a href={state.loginHref}>Log in</a>}
          {state.resetHref && <a href={state.resetHref}>Reset password</a>}
        </p>
      )}
      <label>
        Email
        <input
          autoComplete="email"
          defaultValue={state.values?.email}
          name="email"
          required
          type="email"
        />
      </label>
      <label>
        Username
        <input
          autoComplete="username"
          defaultValue={state.values?.username}
          maxLength={30}
          minLength={3}
          name="username"
          required
          type="text"
        />
      </label>
      <label>
        Password
        <input autoComplete="new-password" minLength={8} name="password" required type="password" />
      </label>
      {redirectTo && <input name="redirect" type="hidden" value={redirectTo} />}
      <button disabled={pending} type="submit">
        {pending ? 'Creating account…' : 'Create account'}
      </button>
      <p className="login-switch">
        Already have an account?{' '}
        <a href={redirectTo ? `/login?redirect=${encodeURIComponent(redirectTo)}` : '/login'}>
          Sign in
        </a>
      </p>
    </form>
  )
}
