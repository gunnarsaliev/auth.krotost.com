import { test, expect, type Page } from '@playwright/test'

import { verifyCentralToken } from '../../src/utilities/jwt'
import { seedTestUser, cleanupTestUser, testUser } from '../helpers/seedUser'

const HUB = 'http://localhost:3000'
const APP_ONE = 'https://app-one-eta-three.vercel.app'
const CALLBACK = `${APP_ONE}/callback`

const loginUrl = (redirect: string) => `${HUB}/login?redirect=${encodeURIComponent(redirect)}`

// Stand in for app-one so the browser can land on its pages without the real app.
async function stubAppOne(page: Page) {
  await page.route(`${APP_ONE}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<p>app-one stub</p>' }),
  )
}

async function waitForAppOne(page: Page, pathname: string): Promise<URL> {
  await page.waitForURL((url) => url.origin === APP_ONE && url.pathname === pathname)
  return new URL(page.url())
}

test.describe('Hub login redirect and SSO logout', () => {
  test.beforeAll(async () => {
    await seedTestUser()
  })

  test.afterAll(async () => {
    await cleanupTestUser()
  })

  test('login → OTT redirect → exchange, then SSO, then central logout', async ({
    page,
    request,
  }) => {
    await stubAppOne(page)

    // 1. Sign in with credentials and land on app-one's callback with a token.
    await page.goto(loginUrl(CALLBACK))
    await page.fill('input[name="email"]', testUser.email)
    await page.fill('input[name="password"]', testUser.password)
    await page.click('button[type="submit"]')

    const callback = await waitForAppOne(page, '/callback')
    const token = callback.searchParams.get('token')
    expect(token).toMatch(/^ott_/)

    // 2. Exchange it server-to-server for the central JWT.
    const exchange = await request.post(`${HUB}/api/auth/exchange`, { data: { token } })
    expect(exchange.status()).toBe(200)
    const body = await exchange.json()
    expect(body.success).toBe(true)
    expect(verifyCentralToken(body.token)).toMatchObject({
      email: testUser.email,
      roles: ['user'],
      iss: 'auth.krotost.com',
    })

    // 3. The token is single-use.
    const replay = await request.post(`${HUB}/api/auth/exchange`, { data: { token } })
    expect(replay.status()).toBe(400)

    // 4. SSO: with a hub session, /login redirects straight back with a fresh token.
    await page.goto(loginUrl(CALLBACK))
    const ssoCallback = await waitForAppOne(page, '/callback')
    const ssoToken = ssoCallback.searchParams.get('token')
    expect(ssoToken).toMatch(/^ott_/)
    expect(ssoToken).not.toBe(token)

    // 5. Central logout ends the hub session and returns to app-one's login page.
    await page.goto(`${HUB}/logout?redirect=${encodeURIComponent(`${APP_ONE}/login`)}`)
    await waitForAppOne(page, '/login')

    // 6. The hub asks for a password again.
    await page.goto(loginUrl(CALLBACK))
    await expect(page.locator('input[name="password"]')).toBeVisible()
  })

  test('shows a generic error for a wrong password', async ({ page }) => {
    await page.goto(loginUrl(CALLBACK))
    await page.fill('input[name="email"]', testUser.email)
    await page.fill('input[name="password"]', 'wrong-password')
    await page.click('button[type="submit"]')

    await expect(page.locator('.login-error')).toHaveText('Invalid email or password')
    await expect(page).toHaveURL(loginUrl(CALLBACK))
  })

  test('refuses to sign in for a redirect outside ALLOWED_ORIGINS', async ({ page }) => {
    await page.goto(loginUrl('https://evil.com/callback'))

    await expect(page.locator('.login-error')).toHaveText('This sign-in link is not valid.')
    await expect(page.locator('input[name="password"]')).toHaveCount(0)
  })
})
