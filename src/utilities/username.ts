const USERNAME_PATTERN = /^[a-z0-9_-]{3,30}$/

export const INVALID_USERNAME =
  'Username must be 3-30 characters: lowercase letters, numbers, _ or -.'

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase()
}

export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(value)
}
