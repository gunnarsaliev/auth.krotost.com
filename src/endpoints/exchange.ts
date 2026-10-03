import type { Endpoint, PayloadRequest } from 'payload'
import { headersWithCors } from 'payload'

import { consumeOtt } from '@/utilities/ottStore'

function invalidTokenResponse(req: PayloadRequest): Response {
  return Response.json(
    { success: false, error: 'Invalid or expired exchange token' },
    { status: 400, headers: headersWithCors({ headers: new Headers(), req }) },
  )
}

export const exchangeEndpoint: Endpoint = {
  path: '/auth/exchange',
  method: 'post',
  handler: async (req: PayloadRequest): Promise<Response> => {
    const body = (await req.json?.()) as { token?: unknown } | undefined
    const token = body?.token

    if (typeof token !== 'string' || token.length === 0) {
      return invalidTokenResponse(req)
    }

    const consumed = consumeOtt(token)

    if (!consumed) {
      return invalidTokenResponse(req)
    }

    return Response.json(
      { success: true, token: consumed.centralJwt },
      { status: 200, headers: headersWithCors({ headers: new Headers(), req }) },
    )
  },
}
