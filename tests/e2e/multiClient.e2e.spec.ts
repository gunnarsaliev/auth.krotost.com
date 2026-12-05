import { createHash, createPublicKey, randomBytes, type JsonWebKey } from 'crypto'
import jwt from 'jsonwebtoken'
import { test, expect, type Page } from '@playwright/test'

import { HUB } from '../helpers/hub'
import { removeApp, seedApp } from '../helpers/seedApp'
import { seedTestUser, cleanupTestUser, testUser } from '../helpers/seedUser'
import { startStubApp } from '../helpers/stubApp'

/**
 * One hub account signs in to a web app and a mobile app, and an API that trusts both apps
 * accepts either token. The API's check is done here the way api-app-one does it: against the
 * hub's public JWKS, with the issuer and a list of accepted audiences.
 */
const WEB = 'multi-e2e-web'
const MOBILE = 'multi-e2e-mobile'
const MOBILE_REDIRECT = 'krotost-e2e://callback'

let stub: Awaited<ReturnType<typeof startStubApp>>

const loginUrl = (redirect: string) => `${HUB}/login?redirect=${encodeURIComponent(redirect)}`

function pkce() {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

/**
 * Browsers can't follow a custom-scheme redirect in a test, so this reads where the hub sent
 * it: a page redirect's Location, or a server action's x-action-redirect header.
 */
function nativeRedirect(page: Page): Promise<URL> {
  return page
    .waitForResponse((res) => {
      const headers = res.headers()
      const target = headers['x-action-redirect'] ?? headers.location ?? ''
      return target.startsWith(MOBILE_REDIRECT)
    })
    .then((res) => {
      const headers = res.headers()
      const target = headers['x-action-redirect'] ?? headers.location
      return new URL(target.replace(/;(push|replace)$/, ''))
    })
}

/** What api-app-one does for every request with `Authorization: Bearer <token>`. */
async function apiAccepts(token: string, audiences: string[]) {
  const { keys } = (await (await fetch(`${HUB}/.well-known/jwks.json`)).json()) as {
    keys: (JsonWebKey & { kid: string })[]
  }
  const { header } = jwt.decode(token, { complete: true }) as { header: { kid: string } }
  const jwk = keys.find((key) => key.kid === header.kid)
  if (!jwk) return null

  try {
    return jwt.verify(token, createPublicKey({ key: jwk, format: 'jwk' }), {
      algorithms: ['RS256'],
      issuer: 'auth.krotost.com',
      audience: audiences as [string, ...string[]],
    }) as jwt.JwtPayload
  } catch {
    return null
  }
}

test.describe('One hub account across the web app, the mobile app and the API', () => {
  test.beforeAll(async () => {
    stub = await startStubApp(3999)
    await seedTestUser()
    await seedApp({ name: 'Web app', slug: WEB, origins: [stub.origin], scopes: ['email'] })
    await seedApp({
      name: 'Mobile app',
      slug: MOBILE,
      origins: [MOBILE_REDIRECT],
      scopes: ['email'],
    })
  })

  test.afterAll(async () => {
    await removeApp(WEB)
    await removeApp(MOBILE)
    await cleanupTestUser()
    await stub.stop()
  })

  test('sign in once, then the mobile app signs in with PKCE, and the API accepts both', async ({
    page,
    request,
  }) => {
    // 1. The web app: password, permission, one-time token, exchange.
    await page.goto(loginUrl(`${stub.origin}/callback`))
    await page.fill('input[name="email"]', testUser.email)
    await page.fill('input[name="password"]', testUser.password)
    await page.click('button[type="submit"]')
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    await page.waitForURL((url) => url.origin === stub.origin && url.pathname === '/callback')
    const webOtt = new URL(page.url()).searchParams.get('token')

    const webExchange = await request.post(`${HUB}/api/auth/exchange`, { data: { token: webOtt } })
    expect(webExchange.status()).toBe(200)
    const webJwt = (await webExchange.json()).token as string

    // 2. The mobile app, in the same browser session: no password, only its own permission.
    const first = pkce()
    await page.goto(
      loginUrl(`${MOBILE_REDIRECT}?code_challenge=${first.challenge}&code_challenge_method=S256`),
    )
    await expect(page.getByText('Mobile app wants to use your Krotost account:')).toBeVisible()
    await expect(page.locator('input[name="password"]')).toHaveCount(0)
    const allowed = nativeRedirect(page)
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    const landed = await allowed

    expect(landed.href.startsWith(`${MOBILE_REDIRECT}?token=ott_`)).toBe(true)
    expect(landed.searchParams.has('code_challenge')).toBe(false)

    const mobileExchange = await request.post(`${HUB}/api/auth/exchange`, {
      data: { token: landed.searchParams.get('token'), code_verifier: first.verifier },
    })
    expect(mobileExchange.status()).toBe(200)
    const mobileJwt = (await mobileExchange.json()).token as string

    // 3. The API trusts both apps, and gets the same person from either token.
    const api = [WEB, MOBILE]
    const fromWeb = await apiAccepts(webJwt, api)
    const fromMobile = await apiAccepts(mobileJwt, api)
    expect(fromWeb).toMatchObject({ aud: WEB, email: testUser.email })
    expect(fromMobile).toMatchObject({ aud: MOBILE, email: testUser.email })
    expect(fromMobile?.id).toBe(fromWeb?.id)

    // With E2E_API_URL set, ask the real api-app-one too (started with
    // CENTRAL_AUTH_AUDIENCES=multi-e2e-web,multi-e2e-mobile and AUTH_URL pointing at this hub).
    const realApi = process.env.E2E_API_URL
    if (realApi) {
      for (const token of [webJwt, mobileJwt]) {
        const me = await request.get(`${realApi}/api/users/me`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        expect(me.status()).toBe(200)
        expect(await me.json()).toMatchObject({
          user: { email: testUser.email },
          strategy: 'central-jwt',
        })
      }
      const anonymous = await request.get(`${realApi}/api/users/me`)
      expect((await anonymous.json()).user).toBeNull()
    }

    // An API that only trusts the web app turns the mobile token away.
    expect(await apiAccepts(mobileJwt, [WEB])).toBeNull()

    // 4. Next time, the mobile app goes straight through (SSO), but a stolen token is useless
    //    without the verifier.
    const second = pkce()
    const sso = nativeRedirect(page)
    await page.goto(loginUrl(`${MOBILE_REDIRECT}?code_challenge=${second.challenge}`)).catch(() => {
      // Chromium aborts the navigation to the custom scheme; the redirect is already captured.
    })
    const ssoToken = (await sso).searchParams.get('token')
    expect(ssoToken).toMatch(/^ott_/)

    const stolen = await request.post(`${HUB}/api/auth/exchange`, { data: { token: ssoToken } })
    expect(stolen.status()).toBe(400)
  })

  test('refuses a mobile sign-in without PKCE', async ({ page }) => {
    await page.goto(loginUrl(MOBILE_REDIRECT))

    await expect(page.locator('.login-error')).toHaveText('This sign-in link is not valid.')
    await expect(page.locator('input[name="password"]')).toHaveCount(0)
  })
})
