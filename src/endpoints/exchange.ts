import type { Endpoint, PayloadRequest } from 'payload'
import { headersWithCors } from 'payload'

import { consumeOtt, type OttPayload } from '@/utilities/ottStore'
import { isVerifier, verifierMatches } from '@/utilities/pkce'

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
    const body = (await req.json?.()) as { token?: unknown; code_verifier?: unknown } | undefined
    const token = body?.token

    const verifier = body?.code_verifier
    if (typeof token !== 'string' || token.length === 0) {
      return invalidTokenResponse(req)
    }
    if (verifier !== undefined && !isVerifier(verifier)) {
      return invalidTokenResponse(req)
    }

    let consumed: OttPayload | null
    try {
      consumed = await consumeOtt(token)
    } catch (error) {
      req.payload?.logger?.error({ err: error, msg: 'OTT store unavailable during exchange' })
      return Response.json(
        { success: false, error: 'Exchange unavailable' },
        { status: 500, headers: headersWithCors({ headers: new Headers(), req }) },
      )
    }

    // A PKCE token needs its verifier. The token is used up either way, so a wrong verifier
    // can't be retried against it.
    if (
      !consumed ||
      (consumed.codeChallenge && !verifierMatches(verifier, consumed.codeChallenge))
    ) {
      return invalidTokenResponse(req)
    }

    return Response.json(
      { success: true, token: consumed.centralJwt },
      { status: 200, headers: headersWithCors({ headers: new Headers(), req }) },
    )
  },
}
