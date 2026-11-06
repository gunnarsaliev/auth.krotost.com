import type { Access } from 'payload'

import type { User } from '@/payload-types'

function isAdmin(user: unknown): boolean {
  return Boolean((user as User | null | undefined)?.roles?.includes('admin'))
}

/** Works for collection access, field access and the admin panel check. */
export const adminOnly = ({ req: { user } }: { req: { user?: unknown } }): boolean => isAdmin(user)

export const selfOrAdmin: Access = ({ req: { user } }) => {
  if (!user) return false
  if (isAdmin(user)) return true

  return { id: { equals: user.id } }
}
