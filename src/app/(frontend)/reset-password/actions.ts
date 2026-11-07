'use server'

import config from '@payload-config'
import { redirect } from 'next/navigation'
import { getPayload } from 'payload'

import type { User } from '@/payload-types'
import { verifyAfterReset } from '@/utilities/verification'

import { PASSWORD_TOO_SHORT } from '../signup/messages'
import { RESET_LINK_INVALID, type ResetState } from './messages'

const MIN_PASSWORD_LENGTH = 8

function text(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

/** Sets the new password. Never signs anyone in: Payload's returned token is discarded. */
export async function resetPasswordAction(
  _prev: ResetState,
  formData: FormData,
): Promise<ResetState> {
  const token = text(formData, 'token')
  const password = text(formData, 'password')

  if (password.length < MIN_PASSWORD_LENGTH) return { error: PASSWORD_TOO_SHORT }
  if (!token) return { error: RESET_LINK_INVALID }

  const payload = await getPayload({ config })

  // Read before resetting, because the reset itself keeps _verified as it was.
  const user = await payload.db.findOne<User>({
    collection: 'users',
    where: {
      and: [
        { resetPasswordToken: { equals: token } },
        { resetPasswordExpiration: { greater_than: new Date().toISOString() } },
      ],
    },
  })
  if (!user) return { error: RESET_LINK_INVALID }

  try {
    // Ends the account's hub sessions as well.
    await payload.resetPassword({
      collection: 'users',
      data: { token, password },
      overrideAccess: true,
    })
  } catch {
    return { error: RESET_LINK_INVALID }
  }

  try {
    await verifyAfterReset(payload, user)
  } catch (error) {
    // The password changed. Another reset will try verifying again.
    payload.logger.error({ err: error, msg: 'Could not verify account after password reset' })
  }

  redirect('/login?reset=1')
}
