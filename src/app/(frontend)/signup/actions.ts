'use server'

import config from '@payload-config'
import { login } from '@payloadcms/next/auth'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'

import type { User } from '@/payload-types'
import { grantPermission, InvalidAppRedirectError, resolveAppRedirect } from '@/utilities/appGate'
import { findAppForRedirect } from '@/utilities/apps'
import { INVALID_USERNAME, isValidUsername, normalizeUsername } from '@/utilities/username'

import { INVALID_REDIRECT, SIGN_IN_UNAVAILABLE } from '../login/messages'
import {
  accountExists,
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

function duplicatePath(error: unknown): 'email' | 'username' | undefined {
  const errors = (error as { data?: { errors?: { path?: string }[] } })?.data?.errors
  const paths = errors?.map(({ path }) => path) ?? []

  if (paths.includes('email')) return 'email'
  if (paths.includes('username')) return 'username'
  return undefined
}

function loginPath(redirectParam: string): string {
  return redirectParam ? `/login?redirect=${encodeURIComponent(redirectParam)}` : '/login'
}

export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const email = text(formData, 'email').trim()
  const username = normalizeUsername(text(formData, 'username'))
  const password = text(formData, 'password')
  const redirectParam = text(formData, 'redirect')
  const values = { email, username }

  const payload = await getPayload({ config })

  // The hidden redirect field is user-controlled, so it is validated again here.
  const app = redirectParam ? await findAppForRedirect(payload, redirectParam) : null
  if (redirectParam && !app) {
    return { error: INVALID_REDIRECT }
  }
  if (!EMAIL_PATTERN.test(email)) return { error: INVALID_EMAIL, values }
  if (!isValidUsername(username)) return { error: INVALID_USERNAME, values }
  if (password.length < MIN_PASSWORD_LENGTH) return { error: PASSWORD_TOO_SHORT, values }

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
    const duplicate = duplicatePath(error)

    if (duplicate === 'email') {
      return {
        error: app ? accountExists(app.name) : EMAIL_TAKEN,
        loginHref: loginPath(redirectParam),
        values,
      }
    }
    if (duplicate === 'username') return { error: USERNAME_TAKEN, values }

    payload.logger?.error({ err: error, msg: 'Sign-up failed' })
    return { error: SIGN_UP_UNAVAILABLE, values }
  }

  let user: User
  try {
    // Sets the payload-token session cookie on success.
    const result = await login({ collection: 'users', config, email, password })
    user = result.user as User
  } catch {
    // The account exists, so normal sign-in is the way forward.
    redirect(loginPath(redirectParam))
  }

  if (!redirectParam || !app) {
    redirect('/')
  }

  try {
    // Registering from an app already shows they want to use it.
    await grantPermission(payload, user, app)
  } catch (error) {
    // The account exists, so don't report sign-up as failed. The gate will ask instead.
    payload.logger?.error({ err: error, msg: 'Could not record permission at sign-up' })
  }

  let target: string
  try {
    target = await resolveAppRedirect(payload, user, redirectParam)
  } catch (error) {
    // The hub session cookie is already set, so signing in again goes through the SSO path.
    return {
      error: error instanceof InvalidAppRedirectError ? INVALID_REDIRECT : SIGN_IN_UNAVAILABLE,
      values,
    }
  }

  redirect(target)
}
