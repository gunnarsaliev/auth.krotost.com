import { generateKeyPairSync } from 'crypto'
import { existsSync, readFileSync } from 'fs'
import path from 'path'
import { config, parse } from 'dotenv'

const REDIS_VARS = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'KV_URL',
  'REDIS_URL',
]

const TEST_ALLOWED_ORIGINS =
  'https://auth.krotost.com,https://auth-krotost-com.vercel.app,https://app-one-eta-three.vercel.app'

function generateTestPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })

  return Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')
}

/**
 * Loads `.env.test` for integration and e2e tests. Tests seed/delete users and Payload
 * pushes schema changes outside production, so they must never reach the app's real
 * database (the one in `.env.local`, pulled from Vercel) or its Upstash Redis.
 */
export function loadTestEnv(): void {
  const root = process.cwd()
  const testEnvPath = path.resolve(root, '.env.test')

  if (!existsSync(testEnvPath)) {
    throw new Error(
      'Missing .env.test: create it with DATABASE_URL (a dev database, never production), and PAYLOAD_SECRET',
    )
  }

  config({ path: testEnvPath, override: true })

  if (!process.env.DATABASE_URL) {
    throw new Error('.env.test must set DATABASE_URL')
  }

  const localEnvPath = path.resolve(root, '.env.local')
  if (existsSync(localEnvPath)) {
    const localDatabaseUrl = parse(readFileSync(localEnvPath)).DATABASE_URL
    if (localDatabaseUrl && localDatabaseUrl === process.env.DATABASE_URL) {
      throw new Error(
        '.env.test DATABASE_URL is the same database as .env.local; use a separate dev database',
      )
    }
  }

  for (const name of REDIS_VARS) {
    delete process.env[name]
  }

  process.env.ALLOWED_ORIGINS ||= TEST_ALLOWED_ORIGINS

  // Set once in the parent process, so forked test workers and the dev server share one key.
  process.env.CENTRAL_AUTH_PRIVATE_KEY ||= generateTestPrivateKey()
}
