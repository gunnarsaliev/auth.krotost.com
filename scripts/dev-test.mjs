// Runs the hub against .env.test. Plain `pnpm dev` loads .env.local, whose database and Redis
// may be production's, and dev mode pushes schema changes to whatever it connects to.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

import { parse } from 'dotenv'

import { BLANKED_VARS, isSameDatabase } from './devTestEnv.mjs'

const read = (file) => (existsSync(file) ? parse(readFileSync(file)) : {})
const test = read('.env.test')
const local = read('.env.local')

if (!test.DATABASE_URL) {
  console.error('Refusing to start: .env.test has no DATABASE_URL')
  process.exit(1)
}
if (local.DATABASE_URL && isSameDatabase(test.DATABASE_URL, local.DATABASE_URL)) {
  console.error('Refusing to start: .env.test points at the .env.local database')
  process.exit(1)
}

if (!test.CENTRAL_AUTH_PRIVATE_KEY && !process.env.CENTRAL_AUTH_PRIVATE_KEY) {
  console.error(
    'Refusing to start: no signing key. Run: node scripts/generate-keys.mjs >> .env.test',
  )
  process.exit(1)
}

const blank = Object.fromEntries(BLANKED_VARS.map((name) => [name, '']))

const child = spawn('pnpm', ['dev'], {
  // HUB_URL lets a phone or emulator reach the hub at a LAN address (e.g. http://192.168.1.20:3000):
  // the hub's own forms are refused unless they come from its SERVER_URL.
  env: {
    ...process.env,
    ...test,
    ...blank,
    SERVER_URL: process.env.HUB_URL || 'http://localhost:3000',
    PORT: '3000',
  },
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('exit', (code) => process.exit(code ?? 0))
