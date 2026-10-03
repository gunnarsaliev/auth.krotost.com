'use server'

import config from '@payload-config'
import { login } from '@payloadcms/next/auth'
import { redirect } from 'next/navigation'

import type { User } from '@/payload-types'
import { issueRedirect } from '@/utilities/issueRedirect'
import { isAllowedRedirect } from '@/utilities/redirects'

import { INVALID_CREDENTIALS, INVALID_REDIRECT, SIGN_IN_UNAVAILABLE, type LoginState } from './messages'

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = formData.get('email')
  const password = formData.get('password')
  const redirectParam = formData.get('redirect')

  // The hidden redirect field is user-controlled, so it is validated again here.
  const hasRedirect = typeof redirectParam === 'string' && redirectParam.length > 0
  if (hasRedirect && !isAllowedRedirect(redirectParam)) {
    return { error: INVALID_REDIRECT }
  }

  if (typeof email !== 'string' || !email || typeof password !== 'string' || !password) {
    return { error: INVALID_CREDENTIALS }
  }

  let user: User
  try {
    // Sets the payload-token session cookie on success.
    const result = await login({ collection: 'users', config, email, password })
    user = result.user as User
  } catch {
    // Wrong password, unknown email and locked accounts all get the same message.
    return { error: INVALID_CREDENTIALS }
  }

  if (!hasRedirect) {
    redirect('/')
  }

  let target: string
  try {
    target = await issueRedirect(user, redirectParam)
  } catch {
    // The hub session cookie is already set, so retrying goes through the SSO path.
    return { error: SIGN_IN_UNAVAILABLE }
  }

  redirect(target)
}
