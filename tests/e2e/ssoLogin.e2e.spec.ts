import { test, expect, type Page } from '@playwright/test'

import { verifyCentralToken } from '../../src/utilities/jwt'
import { HUB } from '../helpers/hub'
import { removeApp, seedApp } from '../helpers/seedApp'
import { seedTestUser, cleanupTestUser, testUser } from '../helpers/seedUser'
import { startStubApp } from '../helpers/stubApp'

const SLUG = 'sso-e2e-app'

let stub: Awaited<ReturnType<typeof startStubApp>>
let callback: string

const loginUrl = (redirect: string) => `${HUB}/login?redirect=${encodeURIComponent(redirect)}`

async function waitForApp(page: Page, pathname: string): Promise<URL> {
  await page.waitForURL((url) => url.origin === stub.origin && url.pathname === pathname)
  return new URL(page.url())
}

test.describe('Hub login redirect and SSO logout', () => {
  test.beforeAll(async () => {
    stub = await startStubApp(3999)
    callback = `${stub.origin}/callback`
    await seedTestUser()
    await seedApp({ slug: SLUG, origins: [stub.origin] })
  })

  test.afterAll(async () => {
    await removeApp(SLUG)
    await cleanupTestUser()
    await stub.stop()
  })

  test('login → permission → OTT redirect → exchange, then SSO, then central logout', async ({
    page,
    request,
  }) => {
    // 1. Sign in, give permission, and land on the app's callback with a token.
    await page.goto(loginUrl(callback))
    await page.fill('input[name="email"]', testUser.email)
    await page.fill('input[name="password"]', testUser.password)
    await page.click('button[type="submit"]')
    await page.getByRole('button', { name: 'Allow', exact: true }).click()

    const landed = await waitForApp(page, '/callback')
    const token = landed.searchParams.get('token')
    expect(token).toMatch(/^ott_/)
    expect(stub.requests.some((url) => url.startsWith('/callback?token=ott_'))).toBe(true)

    // 2. Exchange it server-to-server for the central JWT.
    const exchange = await request.post(`${HUB}/api/auth/exchange`, { data: { token } })
    expect(exchange.status()).toBe(200)
    const body = await exchange.json()
    expect(body.success).toBe(true)
    const claims = verifyCentralToken(body.token, { audience: SLUG })
    expect(claims).toMatchObject({
      email: testUser.email,
      aud: SLUG,
      scope: 'email username',
      iss: 'auth.krotost.com',
    })
    expect(claims).not.toHaveProperty('roles')

    // 3. The token is single-use.
    const replay = await request.post(`${HUB}/api/auth/exchange`, { data: { token } })
    expect(replay.status()).toBe(400)

    // 4. SSO: with a hub session and permission, /login goes straight back with a fresh token.
    await page.goto(loginUrl(callback))
    const ssoLanded = await waitForApp(page, '/callback')
    const ssoToken = ssoLanded.searchParams.get('token')
    expect(ssoToken).toMatch(/^ott_/)
    expect(ssoToken).not.toBe(token)

    // 5. Central logout ends the hub session and returns to the app's login page.
    await page.goto(`${HUB}/logout?redirect=${encodeURIComponent(`${stub.origin}/login`)}`)
    await waitForApp(page, '/login')

    // 6. The hub asks for a password again.
    await page.goto(loginUrl(callback))
    await expect(page.locator('input[name="password"]')).toBeVisible()
  })

  test('shows a generic error for a wrong password', async ({ page }) => {
    await page.goto(loginUrl(callback))
    await page.fill('input[name="email"]', testUser.email)
    await page.fill('input[name="password"]', 'wrong-password')
    await page.click('button[type="submit"]')

    await expect(page.locator('.login-error')).toHaveText('Invalid email or password')
    await expect(page).toHaveURL(loginUrl(callback))
  })

  test('refuses to sign in for a redirect that is not a registered app', async ({ page }) => {
    await page.goto(loginUrl('https://evil.com/callback'))

    await expect(page.locator('.login-error')).toHaveText('This sign-in link is not valid.')
    await expect(page.locator('input[name="password"]')).toHaveCount(0)
  })
})
