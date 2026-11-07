'use server'

import config from '@payload-config'
import { redirect } from 'next/navigation'
import { getPayload, type Payload } from 'payload'

import { findAppForRedirect } from '@/utilities/apps'
import { allowEmailSend } from '@/utilities/sendLimit'
import {
  findByVerificationToken,
  findUserByEmail,
  isUnverified,
  issueVerification,
  withinWindow,
} from '@/utilities/verification'

import { RESEND_SENT, type ResendState } from './messages'

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

/** A redirect carried in a link or form is user-controlled: kept only if it belongs to an app. */
async function validRedirect(payload: Payload, value: string): Promise<string | undefined> {
  return value && (await findAppForRedirect(payload, value)) ? value : undefined
}

function withRedirect(path: string, redirectTo: string | undefined): string {
  if (!redirectTo) return path
  return `${path}${path.includes('?') ? '&' : '?'}redirect=${encodeURIComponent(redirectTo)}`
}

/** Pressing Confirm my email. Never signs anyone in: it sends them to log in. */
export async function confirmEmailAction(formData: FormData): Promise<void> {
  const payload = await getPayload({ config })
  const redirectTo = await validRedirect(payload, text(formData, 'redirect'))
  const user = await findByVerificationToken(payload, text(formData, 'token'))

  if (!user) redirect(withRedirect('/verify?error=used', redirectTo))
  if (!withinWindow(user)) redirect(withRedirect('/verify?error=expired', redirectTo))

  // Payload's own hook clears the token when the flag turns true.
  await payload.update({ collection: 'users', id: user.id, data: { _verified: true } })

  redirect(redirectTo ? `${withRedirect('/login', redirectTo)}&verified=1` : '/login?verified=1')
}

/** Always gives the same answer, so it can't reveal which addresses have accounts. */
export async function resendAction(_prev: ResendState, formData: FormData): Promise<ResendState> {
  const payload = await getPayload({ config })
  const redirectTo = await validRedirect(payload, text(formData, 'redirect'))
  const user = await findUserByEmail(payload, text(formData, 'email'))

  if (user && isUnverified(user) && withinWindow(user) && (await allowEmailSend(user.email))) {
    try {
      await issueVerification(payload, user, redirectTo)
    } catch (error) {
      payload.logger.error({ err: error, msg: 'Could not resend verification email' })
    }
  }

  return { message: RESEND_SENT }
}
