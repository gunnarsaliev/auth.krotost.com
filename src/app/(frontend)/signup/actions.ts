'use server'

import config from '@payload-config'
import { login } from '@payloadcms/next/auth'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'

import type { User } from '@/payload-types'
import { issueRedirect } from '@/utilities/issueRedirect'
import { isAllowedRedirect } from '@/utilities/redirects'
import { INVALID_USERNAME, isValidUsername, normalizeUsername } from '@/utilities/username'

import { INVALID_REDIRECT, SIGN_IN_UNAVAILABLE } from '../login/messages'
import {
  EMAIL_TAKEN,
  INVALID_EMAIL,
  PASSWORD_TOO_SHORT,
  SIGN_UP_UNAVAILABLE,
  USERNAME_TAKEN,
  type SignupState,
} from './messages'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD_LENGTH = 8

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

function duplicateFieldError(error: unknown): string | undefined {
  const errors = (error as { data?: { errors?: { path?: string }[] } })?.data?.errors
  const paths = errors?.map(({ path }) => path) ?? []

  if (paths.includes('email')) return EMAIL_TAKEN
  if (paths.includes('username')) return USERNAME_TAKEN
  return undefined
}

export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const email = text(formData, 'email').trim()
  const username = normalizeUsername(text(formData, 'username'))
  const password = text(formData, 'password')
  const redirectParam = text(formData, 'redirect')
  const values = { email, username }

  // The hidden redirect field is user-controlled, so it is validated again here.
  if (redirectParam && !isAllowedRedirect(redirectParam)) {
    return { error: INVALID_REDIRECT }
  }
  if (!EMAIL_PATTERN.test(email)) return { error: INVALID_EMAIL, values }
  if (!isValidUsername(username)) return { error: INVALID_USERNAME, values }
  if (password.length < MIN_PASSWORD_LENGTH) return { error: PASSWORD_TOO_SHORT, values }

  const payload = await getPayload({ config })

  try {
    // The first account becomes the admin, so it is only ever created at /admin.
    const { totalDocs } = await payload.count({ collection: 'users' })
    if (totalDocs === 0) return { error: SIGN_UP_UNAVAILABLE, values }

    // Local API skips access rules, which is what allows public sign-up. Roles are
    // always set here and never read from the form.
    await payload.create({
      collection: 'users',
      data: { email, username, password, roles: ['user'] },
    })
  } catch (error) {
    const duplicate = duplicateFieldError(error)
    if (!duplicate) payload.logger?.error({ err: error, msg: 'Sign-up failed' })
    return { error: duplicate ?? SIGN_UP_UNAVAILABLE, values }
  }

  let user: User
  try {
    // Sets the payload-token session cookie on success.
    const result = await login({ collection: 'users', config, email, password })
    user = result.user as User
  } catch {
    // The account exists, so normal sign-in is the way forward.
    redirect(redirectParam ? `/login?redirect=${encodeURIComponent(redirectParam)}` : '/login')
  }

  if (!redirectParam) {
    redirect('/')
  }

  let target: string
  try {
    target = await issueRedirect(user, redirectParam)
  } catch {
    // The hub session cookie is already set, so signing in again goes through the SSO path.
    return { error: SIGN_IN_UNAVAILABLE, values }
  }

  redirect(target)
}
