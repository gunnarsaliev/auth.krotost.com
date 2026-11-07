import { getPayload } from 'payload'
import config from '../../src/payload.config.js'

export const testUser: { email: string; password: string; roles: ('admin' | 'user')[] } = {
  email: 'dev@payloadcms.com',
  password: 'test',
  roles: ['user'],
}

/**
 * Seeds a test user for e2e admin tests.
 */
export async function seedTestUser({
  roles = testUser.roles,
}: { roles?: typeof testUser.roles } = {}): Promise<void> {
  const payload = await getPayload({ config })

  // Delete existing test user if any
  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })

  // Create a fresh, already-verified test user. Sign-up itself isn't under test here.
  await payload.create({
    collection: 'users',
    data: { ...testUser, roles, _verified: true },
    disableVerificationEmail: true,
  })
}

/**
 * Cleans up test user after tests
 */
export async function cleanupTestUser(): Promise<void> {
  const payload = await getPayload({ config })

  await payload.delete({
    collection: 'users',
    where: {
      email: {
        equals: testUser.email,
      },
    },
  })
}
