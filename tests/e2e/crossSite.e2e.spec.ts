import { test, expect, type Browser, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { HUB } from '../helpers/hub'
import { removeApp, seedApp } from '../helpers/seedApp'
import { startStubApp } from '../helpers/stubApp'

// Production apps and the hub are on different sites. localhost ports count as the same site, so
// these apps run on 127.0.0.1, and the tests leave them by clicking real links.
const PASSWORD = 'cross-site-e2e-password'
const DOMAIN = '@cross-site-e2e.test'
const OTHER_SITE = { slug: 'cross-e2e-other', name: 'Other Site App', origin: 'http://127.0.0.1:3995' }
const SAME_SITE = { slug: 'cross-e2e-same', name: 'Same Site App', origin: 'http://localhost:3993' }

const stubs: Awaited<ReturnType<typeof startStubApp>>[] = []
let counter = 0

const callback = (origin: string) => `${origin}/callback`
const hubPage = (path: string, origin: string) =>
  `${HUB}/${path}?redirect=${encodeURIComponent(callback(origin))}`

async function register(page: Page, origin: string) {
  counter += 1
  const unique = `${Date.now()}_${counter}`
  await page.goto(hubPage('signup', origin))
  await page.fill('input[name="email"]', `person_${unique}${DOMAIN}`)
  await page.fill('input[name="username"]', `cross_${unique}`)
  await page.fill('input[name="password"]', PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForURL((url) => url.origin === origin)
}

async function clickThrough(page: Page, target: string) {
  await page.goto(`${OTHER_SITE.origin}/start?link=${encodeURIComponent(target)}`)
  await page.getByRole('link', { name: 'continue' }).click()
}

async function freshPage(browser: Browser) {
  return (await browser.newContext()).newPage()
}

test.describe('Arriving from another site', () => {
  test.beforeAll(async () => {
    stubs.push(await startStubApp(3995, '127.0.0.1'), await startStubApp(3993))
    await seedApp({ ...OTHER_SITE, origins: [OTHER_SITE.origin] })
    await seedApp({ ...SAME_SITE, origins: [SAME_SITE.origin] })
  })

  test.afterAll(async () => {
    await removeApp(OTHER_SITE.slug)
    await removeApp(SAME_SITE.slug)
    for (const stub of stubs) await stub.stop()
    const payload = await getPayload({ config })
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
  })

  test('a signed-in person is not asked for their password again', async ({ browser }) => {
    const page = await freshPage(browser)
    await register(page, OTHER_SITE.origin)

    await clickThrough(page, hubPage('login', OTHER_SITE.origin))
    await page.waitForURL((url) => url.origin === OTHER_SITE.origin && url.pathname === '/callback')

    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)
  })

  test('a signed-in person sees the permission screen once, and Allow works', async ({ browser }) => {
    const page = await freshPage(browser)
    await register(page, SAME_SITE.origin)

    await clickThrough(page, hubPage('login', OTHER_SITE.origin))
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    await page.waitForURL((url) => url.origin === OTHER_SITE.origin && url.pathname === '/callback')
    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)

    await clickThrough(page, hubPage('login', OTHER_SITE.origin))
    await page.waitForURL((url) => url.origin === OTHER_SITE.origin && url.pathname === '/callback')
    expect(new URL(page.url()).searchParams.get('token')).toMatch(/^ott_/)
  })

  test('signing out from an app ends the hub session', async ({ browser }) => {
    const page = await freshPage(browser)
    await register(page, OTHER_SITE.origin)
    expect((await page.context().cookies(HUB)).map((c) => c.name)).toContain('payload-token')

    await clickThrough(page, hubPage('logout', OTHER_SITE.origin))
    await page.waitForURL((url) => url.origin === OTHER_SITE.origin)

    expect((await page.context().cookies(HUB)).map((c) => c.name)).not.toContain('payload-token')
    await page.goto(hubPage('login', OTHER_SITE.origin))
    await expect(page.locator('input[name="password"]')).toBeVisible()
  })
})
