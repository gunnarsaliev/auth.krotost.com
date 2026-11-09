import { defineConfig, devices } from '@playwright/test'

import { loadTestEnv } from './tests/helpers/testEnv'

/**
 * Load .env.test (never the production database or Redis).
 * The dev server below gets these values explicitly; process env wins over .env.local in Next.js.
 */
loadTestEnv()

/**
 * See https://playwright.dev/docs/test-configuration.
 */
const hubPort = process.env.E2E_HUB_PORT ?? '3000'

export default defineConfig({
  testDir: './tests/e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* The specs share a seeded user and fixed stub ports, so they can't run in parallel. */
  workers: 1,
  /* The test database can be remote, and a flow makes many round trips. */
  timeout: 120000,
  /* Each page step can take several round trips to a remote test database. */
  expect: { timeout: 15000 },
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    // baseURL: 'http://localhost:3000',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
  ],
  webServer: {
    command: 'pnpm dev',
    // Never reuse a running dev server: it would be connected to the .env.local database.
    reuseExistingServer: false,
    url: `http://localhost:${hubPort}`,
    env: {
      PORT: hubPort,
      SERVER_URL: `http://localhost:${hubPort}`,
      DATABASE_URL: process.env.DATABASE_URL ?? '',
      PAYLOAD_SECRET: process.env.PAYLOAD_SECRET ?? '',
      CENTRAL_AUTH_PRIVATE_KEY: process.env.CENTRAL_AUTH_PRIVATE_KEY ?? '',
      ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? '',
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      RESEND_API_KEY: '',
      EMAIL_CAPTURE_DIR: process.env.EMAIL_CAPTURE_DIR ?? '',
    },
  },
})
