export const EMAIL_TAKEN = 'An account with this email already exists.'
export const USERNAME_TAKEN = 'That username is taken.'
export const INVALID_EMAIL = 'Enter a valid email address.'
export const PASSWORD_TOO_SHORT = 'Password must be at least 8 characters.'
export const PENDING_VERIFICATION =
  'This email is waiting to be verified. Check your inbox, or reset your password to take it over.'
export const SIGN_UP_UNAVAILABLE = 'Sign-up is temporarily unavailable, please try again.'

export const accountExists = (appName: string) =>
  `You already have a Krotost account. Log in to use it with ${appName}.`

export interface SignupState {
  error?: string
  loginHref?: string
  resetHref?: string
  values?: { email: string; username: string }
  /** Set once the account exists: the form is replaced by "Check your email". */
  checkEmail?: { email: string; redirect?: string }
}
