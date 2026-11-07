'use server'

import config from '@payload-config'
import { getPayload, type Payload } from 'payload'

import type { User } from '@/payload-types'
import { grantPermission } from '@/utilities/appGate'
import { findAppForRedirect } from '@/utilities/apps'
import { INVALID_USERNAME, isValidUsername, normalizeUsername } from '@/utilities/username'
import {
  findUserByEmail,
  isDeletableUnverified,
  issueVerification,
  withinWindow,
} from '@/utilities/verification'

import { INVALID_REDIRECT } from '../login/messages'
import {
  accountExists,
  EMAIL_TAKEN,
  INVALID_EMAIL,
  PASSWORD_TOO_SHORT,
  PENDING_VERIFICATION,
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

async function findByUsername(payload: Payload, username: string): Promise<User | null> {
  const { docs } = await payload.find({
    collection: 'users',
    where: { username: { equals: username } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  return docs[0] ?? null
}

type Holders = 'pending' | 'clear'

/**
 * Someone may have registered this address (or username) without ever confirming it. Inside its
 * 24-hour window the account stands, and the owner of the address can take it over by resetting
 * the password. After it, the abandoned account is removed so the address can be used.
 */
async function clearAbandonedHolders(
  payload: Payload,
  email: string,
  username: string,
): Promise<Holders> {
  const byEmail = await findUserByEmail(payload, email)
  if (byEmail && isDeletableUnverified(byEmail) && withinWindow(byEmail)) return 'pending'

  const byUsername = await findByUsername(payload, username)
  const abandoned = [byEmail, byUsername].filter(
    (holder): holder is User => !!holder && isDeletableUnverified(holder) && !withinWindow(holder),
  )

  for (const id of new Set(abandoned.map((holder) => holder.id))) {
    // The Users beforeDelete hook removes the account's permission rows.
    await payload.delete({ collection: 'users', id })
  }
  return 'clear'
}

export async function signupAction(_prev: SignupState, formData: FormData): Promise<SignupState> {
  const email = text(formData, 'email').trim().toLowerCase()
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

  let user: User
  try {
    // The first account becomes the admin, so it is only ever created at /admin.
    const { totalDocs } = await payload.count({ collection: 'users' })
    if (totalDocs === 0) return { error: SIGN_UP_UNAVAILABLE, values }

    // The new password is never applied to an existing account.
    if ((await clearAbandonedHolders(payload, email, username)) === 'pending') {
      return { error: PENDING_VERIFICATION, resetHref: '/forgot-password', values }
    }

    // Local API skips access rules, which is what allows public sign-up. Roles are
    // always set here and never read from the form. The hub sends its own email below.
    user = (await payload.create({
      collection: 'users',
      data: { email, username, password, roles: ['user'] },
      disableVerificationEmail: true,
    })) as User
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

  if (app) {
    try {
      // Registering from an app already shows they want to use it.
      await grantPermission(payload, user, app)
    } catch (error) {
      // The account exists, so don't report sign-up as failed. The gate will ask instead.
      payload.logger?.error({ err: error, msg: 'Could not record permission at sign-up' })
    }
  }

  try {
    await issueVerification(payload, user, app ? redirectParam : undefined)
  } catch (error) {
    // The account exists, and "Check your email" offers a resend.
    payload.logger?.error({ err: error, msg: 'Could not send verification email' })
  }

  return { checkEmail: app ? { email, redirect: redirectParam } : { email } }
}
