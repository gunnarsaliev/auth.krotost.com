'use server'

import config from '@payload-config'
import { getPayload } from 'payload'

import { allowEmailSend } from '@/utilities/sendLimit'

import { RESET_SENT, type ForgotState } from '../reset-password/messages'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Always gives the same answer, so it can't reveal which addresses have accounts. */
export async function forgotPasswordAction(
  _prev: ForgotState,
  formData: FormData,
): Promise<ForgotState> {
  const value = formData.get('email')
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''

  if (EMAIL_PATTERN.test(email) && (await allowEmailSend(email))) {
    const payload = await getPayload({ config })
    try {
      // Sends nothing, without an error, when no account has this address.
      await payload.forgotPassword({ collection: 'users', data: { email } })
    } catch (error) {
      payload.logger.error({ err: error, msg: 'Could not send password reset email' })
    }
  }

  return { message: RESET_SENT }
}
