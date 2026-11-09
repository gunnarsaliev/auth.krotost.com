import { test, expect, type Browser, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { registerAndConfirm, waitForLink } from '../helpers/emails'
import { HUB } from '../helpers/hub'
import { removeApp, seedApp } from '../helpers/seedApp'
import { startStubApp } from '../helpers/stubApp'

const PASSWORD = 'verification-e2e-password'
const NEW_PASSWORD = 'verification-e2e-new-password'
const DOMAIN = '@verification-e2e.test'
const APP = { slug: 'verify-e2e', name: 'Verify App', port: 3992 }
const ORIGIN = `http://localhost:${APP.port}`
const CALLBACK = `${ORIGIN}/callback`
const signupUrl = `${HUB}/signup?redirect=${encodeURIComponent(CALLBACK)}`
const loginUrl = `${HUB}/login?redirect=${encodeURIComponent(CALLBACK)}`

let stub: Awaited<ReturnType<typeof startStubApp>>
let counter = 0

function identity() {
  counter += 1
  const unique = `${Date.now()}_${counter}`
  return { email: `person_${unique}${DOMAIN}`, username: `verify_${unique}`, password: PASSWORD }
}

async function freshPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage()
}

async function waitForApp(page: Page) {
  await page.waitForURL((url) => url.origin === ORIGIN)
  return new URL(page.url())
}

async function submitSignup(page: Page, who: ReturnType<typeof identity>) {
  await page.goto(signupUrl)
  await page.fill('input[name="email"]', who.email)
  await page.fill('input[name="username"]', who.username)
  await page.fill('input[name="password"]', who.password)
  await page.click('button[type="submit"]')
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
}

async function hubSessionCookie(page: Page) {
  return (await page.context().cookies(HUB)).find((cookie) => cookie.name === 'payload-token')
}

test.describe('Email verification and password reset', () => {
  test.beforeAll(async () => {
    stub = await startStubApp(APP.port)
    await seedApp({ ...APP, origins: [ORIGIN] })
  })

  test.afterAll(async () => {
    await removeApp(APP.slug)
    await stub.stop()
    const payload = await getPayload({ config })
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
  })

  test('register from an app, confirm by email, land in the app with a token', async ({
    browser,
  }) => {
    const page = await freshPage(browser)

    await registerAndConfirm(page, signupUrl, identity())

    const landed = await waitForApp(page)
    expect(landed.pathname).toBe('/callback')
    expect(landed.searchParams.get('token')).toMatch(/^ott_/)
  })

  test('the verify link opened in a different browser context still works and signs nobody in', async ({
    browser,
  }) => {
    const who = identity()
    const signupPage = await freshPage(browser)
    await submitSignup(signupPage, who)
    expect(await hubSessionCookie(signupPage)).toBeUndefined()

    const other = await freshPage(browser)
    await other.goto(await waitForLink(who.email, '/verify'))
    await other.getByRole('button', { name: 'Confirm my email' }).click()

    await expect(other.getByText('Email confirmed. Log in to continue.')).toBeVisible()
    expect(new URL(other.url()).pathname).toBe('/login')
    expect(await hubSessionCookie(other)).toBeUndefined()
  })

  test('an unverified login offers resend and gets no token', async ({ browser }) => {
    const who = identity()
    const page = await freshPage(browser)
    await submitSignup(page, who)

    await page.goto(loginUrl)
    await page.fill('input[name="email"]', who.email)
    await page.fill('input[name="password"]', who.password)
    await page.click('button[type="submit"]')

    await expect(
      page.getByText('Confirm your email to continue. Check your inbox for the link.'),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send a new link' })).toBeVisible()
    expect(new URL(page.url()).origin).toBe(HUB)
  })

  test('forgot password → email → new password → log in → app', async ({ browser }) => {
    const who = identity()
    await registerAndConfirm(await freshPage(browser), signupUrl, who)

    const page = await freshPage(browser)
    await page.goto(loginUrl)
    await page.getByRole('link', { name: 'Forgot password?' }).click()
    await page.fill('input[name="email"]', who.email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.getByText(/we’ve sent a link to reset the password/)).toBeVisible()

    await page.goto(await waitForLink(who.email, '/reset-password'))
    await page.fill('input[name="password"]', NEW_PASSWORD)
    await page.getByRole('button', { name: 'Set password' }).click()
    await expect(page.getByText('Password changed. Log in with your new password.')).toBeVisible()
    expect(await hubSessionCookie(page)).toBeUndefined()

    await page.goto(loginUrl)
    await page.fill('input[name="email"]', who.email)
    await page.fill('input[name="password"]', NEW_PASSWORD)
    await page.click('button[type="submit"]')
    expect((await waitForApp(page)).searchParams.get('token')).toMatch(/^ott_/)
  })

  test('a reset link cannot be used twice', async ({ browser }) => {
    const who = identity()
    await registerAndConfirm(await freshPage(browser), signupUrl, who)

    const page = await freshPage(browser)
    await page.goto(`${HUB}/forgot-password`)
    await page.fill('input[name="email"]', who.email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    const link = await waitForLink(who.email, '/reset-password')

    await page.goto(link)
    await page.fill('input[name="password"]', NEW_PASSWORD)
    await page.getByRole('button', { name: 'Set password' }).click()
    await expect(page.getByText('Password changed. Log in with your new password.')).toBeVisible()

    await page.goto(link)
    await page.fill('input[name="password"]', 'yet-another-password')
    await page.getByRole('button', { name: 'Set password' }).click()
    await expect(
      page.getByText('This reset link has already been used or has expired.'),
    ).toBeVisible()
  })
})
