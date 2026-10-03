export const INVALID_CREDENTIALS = 'Invalid email or password'
export const INVALID_REDIRECT = 'This sign-in link is not valid.'
export const SIGN_IN_UNAVAILABLE = 'Sign-in is temporarily unavailable, please try again.'

export interface LoginState {
  error?: string
}
