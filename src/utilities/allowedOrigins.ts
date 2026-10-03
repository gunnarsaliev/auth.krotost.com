const DEV_ORIGINS = ['http://localhost:3000', 'http://localhost:3001']

function stripTrailingSlashes(origin: string): string {
  return origin.trim().replace(/\/+$/, '')
}

export function getAllowedOrigins(): string[] {
  const configured = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map(stripTrailingSlashes)
    .filter((origin) => origin.length > 0)

  if (process.env.NODE_ENV !== 'development') {
    return configured
  }

  const devOriginsToAdd = DEV_ORIGINS.filter((origin) => !configured.includes(origin))

  return [...configured, ...devOriginsToAdd]
}
