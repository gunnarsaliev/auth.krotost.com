import { getPublicJwks } from '@/utilities/jwt'

// Read at request time, because the key is only available at runtime.
export const dynamic = 'force-dynamic'

export function GET(): Response {
  return Response.json(getPublicJwks(), {
    headers: { 'Cache-Control': 'public, max-age=300' },
  })
}
