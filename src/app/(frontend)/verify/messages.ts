export const LINK_USED_OR_EXPIRED = 'This link has already been used or has expired.'
export const WINDOW_ENDED =
  'This account wasn’t confirmed within 24 hours. Register again to continue.'
export const RESEND_SENT = 'If that address is waiting to be confirmed, we’ve sent a new link.'
export const EMAIL_CONFIRMED = 'Email confirmed. Log in to continue.'

export interface ResendState {
  message?: string
}
