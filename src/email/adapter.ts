import { resendAdapter } from '@payloadcms/email-resend'
import type { EmailAdapter } from 'payload'

import { captureAdapter } from './capture'

const DEFAULT_FROM = 'office@mail.krotost.com'
const FROM_NAME = 'Krotost'

/**
 * Resend when a key is set. Without one, production refuses to start rather than silently
 * dropping verification and reset emails; development and tests capture them instead.
 */
export function createEmailAdapter(env: NodeJS.ProcessEnv = process.env): EmailAdapter {
  const defaultFromAddress = env.EMAIL_FROM || DEFAULT_FROM

  if (env.RESEND_API_KEY) {
    return resendAdapter({ apiKey: env.RESEND_API_KEY, defaultFromAddress, defaultFromName: FROM_NAME })
  }

  if (env.NODE_ENV === 'production') {
    throw new Error('RESEND_API_KEY is not set: the hub cannot send verification or reset emails')
  }

  return captureAdapter({
    captureDir: env.EMAIL_CAPTURE_DIR || undefined,
    defaultFromAddress,
    defaultFromName: FROM_NAME,
    logLinks: env.NODE_ENV === 'development',
  })
}
