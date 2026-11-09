export const INVALID_CREDENTIALS = 'Invalid email or password'
export const INVALID_REDIRECT = 'This sign-in link is not valid.'
export const CONFIRM_EMAIL_FIRST = 'Confirm your email to continue. Check your inbox for the link.'
export const CONFIRM_BY_RESET =
  'Your email hasn’t been confirmed yet. Reset your password to confirm it.'
export const SIGN_IN_UNAVAILABLE = 'Sign-in is temporarily unavailable, please try again.'

export interface LoginState {
  error?: string
  /** An unconfirmed account inside its window: the form offers to resend the link. */
  resendEmail?: string
  /** An account from before verification: the form links to forgot-password. */
  resetHref?: string
  /** An unconfirmed account past its window: the form links to sign-up. */
  signupHref?: string
}
