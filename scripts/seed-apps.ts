// Registers app-one for local work. Run with `pnpm seed:apps`, which loads .env.test.
import { existsSync, readFileSync } from 'fs'

import { parse } from 'dotenv'

import { isSameDatabase } from './devTestEnv.mjs'

const databaseUrl = process.env.DATABASE_URL ?? ''
const localUrl = existsSync('.env.local')
  ? parse(readFileSync('.env.local')).DATABASE_URL
  : undefined

if (!databaseUrl || (localUrl && isSameDatabase(databaseUrl, localUrl))) {
  console.error('Refusing to seed: DATABASE_URL is missing or is the .env.local database')
  process.exit(1)
}

const { getPayload } = await import('payload')
const { default: config } = await import('../src/payload.config')

const payload = await getPayload({ config })
const data = {
  name: 'app-one',
  slug: 'app-one',
  origins: [{ origin: 'http://localhost:3001' }],
  scopes: ['email', 'username'] as ('email' | 'username')[],
}

const { docs } = await payload.find({ collection: 'apps', where: { slug: { equals: data.slug } } })

if (docs[0]) {
  await payload.update({ collection: 'apps', id: docs[0].id, data })
} else {
  await payload.create({ collection: 'apps', data })
}

console.log('Seeded app-one')
process.exit(0)
