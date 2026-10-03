import type { Payload } from 'payload'
import config from '@/payload.config'
import { createPayloadRequest, getPayload } from 'payload'
import { describe, it, beforeAll, expect } from 'vitest'

import { exchangeEndpoint } from '@/endpoints/exchange'

let payload: Payload

describe('CORS on /auth/exchange', () => {
  beforeAll(async () => {
    const payloadConfig = await config
    payload = await getPayload({ config: payloadConfig })
  })

  it.each(['https://auth.krotost.com', 'https://auth-krotost-com.vercel.app'])(
    'returns Access-Control-Allow-Origin for allowed origin %s',
    async (origin) => {
      const payloadConfig = await config
      const request = new Request('http://localhost:3000/api/auth/exchange', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const payloadRequest = await createPayloadRequest({ config: payloadConfig, request })

      const res = await exchangeEndpoint.handler(payloadRequest)

      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    },
  )

  it('does not return an Access-Control-Allow-Origin for a disallowed origin', async () => {
    const payloadConfig = await config
    const request = new Request('http://localhost:3000/api/auth/exchange', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    const payloadRequest = await createPayloadRequest({ config: payloadConfig, request })

    const res = await exchangeEndpoint.handler(payloadRequest)

    expect(res.headers.get('Access-Control-Allow-Origin')).not.toBe('https://evil.example.com')
  })
})
