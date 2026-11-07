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
      return { docs: [...permissions] }
    }),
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

  return { payload, permissions, createUser, failPermissionWrites, verified }
}
