import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { Users } from './collections/Users'
import { AppPermissions } from './collections/AppPermissions'
import { Apps } from './collections/Apps'
import { Media } from './collections/Media'
import { createEmailAdapter } from './email/adapter'
import { exchangeEndpoint } from './endpoints/exchange'
import { getAllowedOrigins } from './utilities/allowedOrigins'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [Users, Media, Apps, AppPermissions],
  editor: lexicalEditor(),
  email: createEmailAdapter(),
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
  }),
  sharp,
  plugins: [],
  endpoints: [exchangeEndpoint],
  cors: getAllowedOrigins(),
  csrf: getAllowedOrigins(),
})
