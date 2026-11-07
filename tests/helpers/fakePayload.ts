import { vi } from 'vitest'

export const FAKE_APP = {
  id: 7,
  name: 'App Two',
  slug: 'app-two',
  origins: [{ origin: 'https://app-two.test' }],
  scopes: ['email', 'username'],
}
export const FAKE_CALLBACK = 'https://app-two.test/callback'

type Row = { id: number; user: number; app: number; scopes: string[] }
export type FakeAccount = {
  id: number
  email: string
  username?: string | null
  roles: string[]
  _verified?: boolean | null
  createdAt: string
}
type Where = Record<string, { equals: unknown }>
type CreateData = Row & Record<string, unknown>

/**
 * A stand-in for the Local API that knows one registered app and keeps permission rows in
 * memory. Action specs use it so they run the real permission gate without a database.
 */
export function createFakePayload() {
  const permissions: Row[] = []
  const createUser = vi.fn()
  const failPermissionWrites = { value: false }
  // Accounts are verified unless a spec says otherwise.
  const verified = new Map<number, boolean | null>()
  // Existing accounts that sign-up may find holding an email or username.
  const accounts: FakeAccount[] = []

  const payload = {
    logger: { error: vi.fn() },
    auth: vi.fn(async (): Promise<{ user: unknown }> => ({ user: null })),
    count: vi.fn(async () => ({ totalDocs: 1 })),
    findByID: vi.fn(async ({ id }: { collection: string; id: number }) => ({
      id,
      _verified: verified.has(id) ? verified.get(id) : true,
    })),
    find: vi.fn(async ({ collection, where }: { collection: string; where: never }) => {
      if (collection === 'apps') {
        const origin = (where as Record<string, { equals: string }>)['origins.origin'].equals
        return { docs: origin === FAKE_APP.origins[0].origin ? [FAKE_APP] : [] }
      }
      if (collection === 'users') {
        const [[field, condition]] = Object.entries(where as Where)
        return { docs: accounts.filter((account) => account[field as keyof FakeAccount] === condition.equals) }
      }
      return { docs: [...permissions] }
    }),
    delete: vi.fn(async ({ collection, id }: { collection: string; id: number }) => {
      if (collection !== 'users') throw new Error(`fake delete does not support ${collection}`)
      const index = accounts.findIndex((account) => account.id === id)
      if (index >= 0) accounts.splice(index, 1)
      // Mirrors the Users beforeDelete hook.
      for (let i = permissions.length - 1; i >= 0; i--) {
        if (permissions[i].user === id) permissions.splice(i, 1)
      }
      return { id }
    }),
    db: { updateOne: vi.fn(async () => undefined) },
    sendEmail: vi.fn(async () => undefined),
    create: vi.fn(async ({ collection, data }: { collection: string; data: CreateData }) => {
      if (collection === 'users') return createUser({ data })
      if (failPermissionWrites.value) throw new Error('database down')
      const row = { ...data, id: permissions.length + 1 }
      permissions.push(row)
      return row
    }),
    update: vi.fn(async ({ id, data }: { id: number; data: Partial<Row> }) => {
      const row = permissions.find((candidate) => candidate.id === id) as Row
      Object.assign(row, data)
      return row
    }),
  }

  return { payload, permissions, createUser, failPermissionWrites, verified, accounts }
}
