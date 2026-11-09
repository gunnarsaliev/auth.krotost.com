import { GRAPHQL_POST } from '@payloadcms/next/routes'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { capturedEmails, clearCapturedEmails } from '@/email/capture'
import { __resetSendLimitsForTests } from '@/utilities/sendLimit'

import { Media } from '@/collections/Media'
import { Users } from '@/collections/Users'
import config from '@/payload.config'
import type { User } from '@/payload-types'

const DOMAIN = '@access-spec.test'
const PASSWORD = 'access-spec-password'

let payload: Payload
let member: User & { collection: 'users' }
let other: User & { collection: 'users' }
let admin: User & { collection: 'users' }

async function removeSpecUsers() {
  await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
}

async function seed(name: string, roles: User['roles']) {
  const doc = await payload.create({
    collection: 'users',
    data: { email: `${name}${DOMAIN}`, password: PASSWORD, roles, _verified: true },
    disableVerificationEmail: true,
  })
  return { ...doc, collection: 'users' as const }
}

describe('Users access rules', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await removeSpecUsers()
    member = await seed('member', ['user'])
    other = await seed('other', ['user'])
    admin = await seed('admin', ['admin'])
  })

  afterAll(async () => {
    await removeSpecUsers()
  })

  it('shows a regular user only their own account', async () => {
    const { docs } = await payload.find({
      collection: 'users',
      overrideAccess: false,
      user: member,
    })

    expect(docs.map((doc) => doc.id)).toEqual([member.id])
  })

  it('shows an admin other accounts', async () => {
    const found = await payload.findByID({
      collection: 'users',
      id: other.id,
      overrideAccess: false,
      user: admin,
    })

    expect(found.email).toBe(other.email)
  })

  it('stops a regular user changing another account', async () => {
    await expect(
      payload.update({
        collection: 'users',
        id: other.id,
        data: { password: 'taken-over-password' },
        overrideAccess: false,
        user: member,
      }),
    ).rejects.toThrow()
  })

  it('lets a regular user change their own account but not their roles', async () => {
    const updated = await payload.update({
      collection: 'users',
      id: member.id,
      data: { username: 'access_spec_member', roles: ['admin'] },
      overrideAccess: false,
      user: member,
    })

    expect(updated.username).toBe('access_spec_member')
    expect(updated.roles).toEqual(['user'])
  })

  it('stops a regular user deleting an account, including their own', async () => {
    for (const id of [other.id, member.id]) {
      await expect(
        payload.delete({ collection: 'users', id, overrideAccess: false, user: member }),
      ).rejects.toThrow()
    }
  })

  it('stops a regular user creating accounts through the API', async () => {
    await expect(
      payload.create({
        collection: 'users',
        data: { email: `made${DOMAIN}`, password: PASSWORD, roles: ['admin'] },
        overrideAccess: false,
        user: member,
      }),
    ).rejects.toThrow()
  })

  it('stops anonymous visitors creating accounts through the API', async () => {
    await expect(
      payload.create({
        collection: 'users',
        data: { email: `anon${DOMAIN}`, password: PASSWORD, roles: ['admin'] },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
  })

  it('stops a regular user uploading media', async () => {
    const canCreate = await Media.access?.create?.({ req: { user: member } } as never)

    expect(canCreate).toBe(false)
  })

  it('opens the admin panel to admins only', async () => {
    expect(await Users.access?.admin?.({ req: { user: member } } as never)).toBe(false)
    expect(await Users.access?.admin?.({ req: { user: admin } } as never)).toBe(true)
  })

  it.each([
    [0, ['admin']],
    [1, ['user']],
  ])('with %i existing accounts, a new account gets roles %j', async (totalDocs, roles) => {
    const count = vi.fn().mockResolvedValue({ totalDocs })
    const hook = Users.hooks?.beforeChange?.[0]

    const data = await hook?.({
      data: { roles: ['user'] },
      operation: 'create',
      req: { payload: { count } },
    } as never)

    expect(data.roles).toEqual(roles)
  })

  it('does not change roles when an account is updated', async () => {
    const count = vi.fn().mockResolvedValue({ totalDocs: 0 })
    const hook = Users.hooks?.beforeChange?.[0]

    const data = await hook?.({
      data: { roles: ['user'] },
      operation: 'update',
      req: { payload: { count } },
    } as never)

    expect(data.roles).toEqual(['user'])
  })

  describe('email verification', () => {
    async function fresh(name: string) {
      const doc = await payload.create({
        collection: 'users',
        data: { email: `${name}${DOMAIN}`, password: PASSWORD, roles: ['user'] },
      })
      return { ...doc, collection: 'users' as const }
    }

    async function storedToken(id: number): Promise<string> {
      const row = await payload.db.findOne<User>({
        collection: 'users',
        where: { id: { equals: id } },
      })
      return row?._verificationToken as string
    }

    it('stops a user from verifying themselves', async () => {
      const user = await fresh('self-verify')
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { _verified: true },
        overrideAccess: false,
        user,
      })

      expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(false)
    })

    it('hides the flag from the user themselves', async () => {
      const found = await payload.findByID({
        collection: 'users',
        id: member.id,
        overrideAccess: false,
        user: member,
      })

      expect(found._verified).toBeUndefined()
    })

    it('lets a hub admin mark an account verified', async () => {
      const user = await fresh('admin-verifies')
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { _verified: true },
        overrideAccess: false,
        user: admin,
      })

      expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(true)
    })

    it('stops a user changing their own email', async () => {
      await payload.update({
        collection: 'users',
        id: member.id,
        data: { email: `changed${DOMAIN}` },
        overrideAccess: false,
        user: member,
      })

      expect((await payload.findByID({ collection: 'users', id: member.id })).email).toBe(
        member.email,
      )
    })

    it('lets a hub admin change an email', async () => {
      const user = await fresh('admin-renames')
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { email: `renamed${DOMAIN}` },
        overrideAccess: false,
        user: admin,
      })

      expect((await payload.findByID({ collection: 'users', id: user.id })).email).toBe(
        `renamed${DOMAIN}`,
      )
    })

    it('keeps the email field unique and required', () => {
      const email = payload.collections.users.config.fields.find(
        (field) => 'name' in field && field.name === 'email',
      ) as { unique?: boolean; required?: boolean }

      expect(email.unique).toBe(true)
      expect(email.required).toBe(true)
    })

    it('closes Payload’s public verify route', async () => {
      const user = await fresh('rest-verify')
      const token = await storedToken(user.id)
      expect(token).toBeTruthy()

      const response = await handleEndpoints({
        config: payload.config,
        request: new Request(`http://localhost:3000/api/users/verify/${token}`, {
          method: 'POST',
        }),
      })

      expect(response.status).toBe(403)
      expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(false)
    })

    it('has no verifyEmail GraphQL mutation for users', async () => {
      const user = await fresh('graphql-verify')
      const token = await storedToken(user.id)

      const response = await GRAPHQL_POST(config)(
        new Request('http://localhost:3000/api/graphql', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: `mutation { verifyEmailUser(token: "${token}") }` }),
        }),
      )
      const body = await response.json()

      expect(JSON.stringify(body.errors)).toMatch(/verifyEmailUser/)
      expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(false)
    })

    it('applies the hub’s sending limit to Payload’s REST forgot-password route', async () => {
      const user = await fresh('rest-forgot')
      clearCapturedEmails()
      __resetSendLimitsForTests()

      const post = () =>
        handleEndpoints({
          config: payload.config,
          request: new Request('http://localhost:3000/api/users/forgot-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: user.email.toUpperCase() }),
          }),
        })
      const first = await post()
      // Payload's own minimum interval is 15 s; the hub allows one a minute.
      await payload.db.updateOne({
        collection: 'users',
        id: user.id,
        data: { resetPasswordRequestedAt: null },
        returning: false,
      })
      const second = await post()

      expect(first.status).toBe(200)
      expect(second.status).toBe(200)
      expect(await second.json()).toEqual(await first.clone().json())
      expect(capturedEmails().filter((sent) => sent.to === user.email)).toHaveLength(1)
    })

    it('sends the hub’s own email when an account is created', async () => {
      clearCapturedEmails()
      await fresh('gets-email')

      const [email] = capturedEmails().filter((sent) => sent.to === `gets-email${DOMAIN}`)
      expect(email.subject).toBe('Confirm your Krotost email')
      expect(email.html).toContain(`${process.env.SERVER_URL ?? ''}/verify?token=`)
    })
  })
})
