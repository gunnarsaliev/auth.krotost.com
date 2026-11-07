export const RESET_SENT =
  'If an account exists for that address, we’ve sent a link to reset the password. It lasts 1 hour.'
export const RESET_LINK_INVALID = 'This reset link has already been used or has expired.'
export const PASSWORD_RESET = 'Password changed. Log in with your new password.'

export interface ForgotState {
  message?: string
}

export interface ResetState {
  error?: string
}
