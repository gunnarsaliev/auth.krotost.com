'use server'

import config from '@payload-config'
import { login } from '@payloadcms/next/auth'
import { redirect } from 'next/navigation'
import { getPayload, UnverifiedEmail } from 'payload'

import type { User } from '@/payload-types'
import {
  InvalidAppRedirectError,
  resolveAppRedirect,
  UnverifiedAccountError,
} from '@/utilities/appGate'
import { findAppForRedirect } from '@/utilities/apps'
import { findUserByEmail, withinWindow } from '@/utilities/verification'

import { WINDOW_ENDED } from '../verify/messages'

import {
  CONFIRM_BY_RESET,
  CONFIRM_EMAIL_FIRST,
  INVALID_CREDENTIALS,
  INVALID_REDIRECT,
  SIGN_IN_UNAVAILABLE,
  type LoginState,
} from './messages'

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = formData.get('email')
  const password = formData.get('password')
  const redirectParam = formData.get('redirect')
  const payload = await getPayload({ config })

  // The hidden redirect field is user-controlled, so it is validated again here.
  const hasRedirect = typeof redirectParam === 'string' && redirectParam.length > 0
  if (hasRedirect && !(await findAppForRedirect(payload, redirectParam))) {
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
  } catch (error) {
    // Payload checks the password before the verified flag, so only the right password gets here.
    if (error instanceof UnverifiedEmail) {
      const account = await findUserByEmail(payload, email)
      if (account && !withinWindow(account)) {
        const signupHref = hasRedirect
          ? `/signup?redirect=${encodeURIComponent(redirectParam)}`
          : '/signup'
        return { error: WINDOW_ENDED, signupHref }
      }
      return { error: CONFIRM_EMAIL_FIRST, resendEmail: account?.email }
    }
    // Wrong password, unknown email and locked accounts all get the same message.
    return { error: INVALID_CREDENTIALS }
  }

  if (!hasRedirect) {
    redirect('/')
  }

  let target: string
  try {
    target = await resolveAppRedirect(payload, user, redirectParam)
  } catch (error) {
    if (error instanceof UnverifiedAccountError) {
      return error.needsReset
        ? { error: CONFIRM_BY_RESET, resetHref: '/forgot-password' }
        : { error: CONFIRM_EMAIL_FIRST }
    }
    // The hub session cookie is already set, so retrying goes through the SSO path.
    return {
      error: error instanceof InvalidAppRedirectError ? INVALID_REDIRECT : SIGN_IN_UNAVAILABLE,
    }
  }

  redirect(target)
}
