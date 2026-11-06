const DEV_ORIGINS = ['http://localhost:3000', 'http://localhost:3001']

function stripTrailingSlashes(origin: string): string {
  return origin.trim().replace(/\/+$/, '')
}

// The hub's own forms send this origin, and are refused by the CSRF check without it.
function hubOrigin(): string[] {
  try {
    return [new URL(process.env.SERVER_URL ?? '').origin]
  } catch {
    return []
  }
}

export function getAllowedOrigins(): string[] {
  const configured = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map(stripTrailingSlashes)
    .filter((origin) => origin.length > 0)

  const extras = process.env.NODE_ENV === 'development' ? [...hubOrigin(), ...DEV_ORIGINS] : hubOrigin()

  return [...new Set([...configured, ...extras])]
}
