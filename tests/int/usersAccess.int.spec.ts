import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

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
    data: { email: `${name}${DOMAIN}`, password: PASSWORD, roles },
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
})
