import React from 'react'

import type { App } from '@/payload-types'

import { allowAction, denyAction } from './actions'

const SCOPE_LABELS: Record<App['scopes'][number], string> = {
  email: 'Email address',
  username: 'Username',
}

export function AuthorizeForm({
  appName,
  error,
  redirectTo,
  scopes,
}: {
  appName: string
  error?: string
  redirectTo: string
  scopes: App['scopes']
}) {
  return (
    <form className="login-form">
      <h1>Give permission</h1>
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
      <p>{appName} wants to use your Krotost account:</p>
      <ul>
        {scopes.map((scope) => (
          <li key={scope}>{SCOPE_LABELS[scope]}</li>
        ))}
      </ul>
      <input name="redirect" type="hidden" value={redirectTo} />
      <button formAction={allowAction} type="submit">
        Allow
      </button>
      <button className="login-secondary" formAction={denyAction} type="submit">
        Don&apos;t allow
      </button>
    </form>
  )
}
