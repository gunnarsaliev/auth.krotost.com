import { test, expect, type Browser, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { HUB } from '../helpers/hub'
import { removeApp, seedApp } from '../helpers/seedApp'
import { startStubApp } from '../helpers/stubApp'

const PASSWORD = 'permissions-e2e-password'
const DOMAIN = '@permissions-e2e.test'
const apps = {
  a: { slug: 'perm-e2e-a', name: 'App A', port: 3996 },
  b: { slug: 'perm-e2e-b', name: 'App B', port: 3997 },
  c: { slug: 'perm-e2e-c', name: 'App C', port: 3998 },
}

const stubs: Awaited<ReturnType<typeof startStubApp>>[] = []
let counter = 0

const callback = (app: { port: number }) => `http://localhost:${app.port}/callback`
const signupUrl = (app: { port: number }) =>
  `${HUB}/signup?redirect=${encodeURIComponent(callback(app))}`
const loginUrl = (app: { port: number }) =>
  `${HUB}/login?redirect=${encodeURIComponent(callback(app))}`

function waitForCallback(page: Page, app: { port: number }) {
  return page.waitForURL((url) => url.origin === `http://localhost:${app.port}`)
}

function identity() {
  counter += 1
  const unique = `${Date.now()}_${counter}`
  return { email: `person_${unique}${DOMAIN}`, username: `perm_${unique}` }
}

async function register(page: Page, app: { port: number }) {
  const who = identity()
  await page.goto(signupUrl(app))
  await page.fill('input[name="email"]', who.email)
  await page.fill('input[name="username"]', who.username)
  await page.fill('input[name="password"]', PASSWORD)
  await page.click('button[type="submit"]')
  return who
}

async function freshPage(browser: Browser) {
  return (await browser.newContext()).newPage()
}

test.describe('App permissions', () => {
  test.beforeAll(async () => {
    for (const app of Object.values(apps)) {
      stubs.push(await startStubApp(app.port))
      await seedApp({ ...app, origins: [`http://localhost:${app.port}`] })
    }
  })

  test.afterAll(async () => {
    for (const app of Object.values(apps)) await removeApp(app.slug)
    for (const stub of stubs) await stub.stop()
    const payload = await getPayload({ config })
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
  })

  test('registering from an app skips the permission screen', async ({ browser }) => {
    const page = await freshPage(browser)

    await register(page, apps.a)
    await waitForCallback(page, apps.a)

    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)
  })

  test('a second app asks permission once, then not again', async ({ browser }) => {
    const page = await freshPage(browser)
    await register(page, apps.a)
    await waitForCallback(page, apps.a)

    await page.goto(loginUrl(apps.b))
    await expect(page).toHaveURL(/\/authorize\?/)
    await expect(page.getByText('App B wants to use your Krotost account')).toBeVisible()
    await expect(page.getByText('Email address')).toBeVisible()
    await expect(page.getByText('Username')).toBeVisible()
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    await waitForCallback(page, apps.b)
    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)

    await page.goto(loginUrl(apps.b))
    await waitForCallback(page, apps.b)
    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)
  })

  test("Don't allow returns with no token and asks again next time", async ({ browser }) => {
    const page = await freshPage(browser)
    await register(page, apps.a)
    await waitForCallback(page, apps.a)

    await page.goto(loginUrl(apps.c))
    await page.getByRole('button', { name: "Don't allow" }).click()
    await waitForCallback(page, apps.c)
    const denied = new URL(page.url())
    expect(denied.searchParams.get('error')).toBe('access_denied')
    expect(denied.searchParams.has('token')).toBe(false)

    await page.goto(loginUrl(apps.c))
    await expect(page).toHaveURL(/\/authorize\?/)
  })

  test('registering with an existing email leads through login to permission', async ({
    browser,
  }) => {
    const first = await freshPage(browser)
    const who = await register(first, apps.a)
    await waitForCallback(first, apps.a)

    const page = await freshPage(browser)
    await page.goto(signupUrl(apps.b))
    await page.fill('input[name="email"]', who.email)
    await page.fill('input[name="username"]', identity().username)
    await page.fill('input[name="password"]', PASSWORD)
    await page.click('button[type="submit"]')
    await expect(page.locator('.login-error')).toContainText(
      'You already have a Krotost account. Log in to use it with App B.',
    )

    await page.locator('.login-error a').click()
    await expect(page.getByRole('heading', { name: 'Log in to App B' })).toBeVisible()
    await page.fill('input[name="email"]', who.email)
    await page.fill('input[name="password"]', PASSWORD)
    await page.click('button[type="submit"]')

    await expect(page).toHaveURL(/\/authorize\?/)
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    await waitForCallback(page, apps.b)
    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)
  })
})
