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
export default defineConfig({
  testDir: './tests/e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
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
    url: 'http://localhost:3000',
    env: {
      DATABASE_URL: process.env.DATABASE_URL ?? '',
      PAYLOAD_SECRET: process.env.PAYLOAD_SECRET ?? '',
      CENTRAL_AUTH_SECRET: process.env.CENTRAL_AUTH_SECRET ?? '',
      ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? 'https://app-one-eta-three.vercel.app',
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
    },
  },
})
