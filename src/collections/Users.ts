import type {
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionConfig,
} from 'payload'

import { adminOnly, selfOrAdmin } from '@/access/roles'
import { INVALID_USERNAME, isValidUsername } from '@/utilities/username'

// The first account is created at /admin and must be able to get back in, because the
// admin panel is limited to admins. Public sign-up refuses to create the first account.
const firstAccountIsAdmin: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  if (operation !== 'create') return data

  const { totalDocs } = await req.payload.count({ collection: 'users', req })

  return totalDocs === 0 ? { ...data, roles: ['admin'] } : data
}

const removePermissions: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await req.payload.delete({
    collection: 'app-permissions',
    where: { user: { equals: id } },
    req,
  })
}

export const Users: CollectionConfig = {
  slug: 'users',
  admin: {
    useAsTitle: 'email',
  },
  auth: {
    tokenExpiration: 7200,
  },
  // Anyone can register, so a signed-in user must not get Payload's default of full access.
  access: {
    admin: adminOnly,
    create: adminOnly,
    delete: adminOnly,
    read: selfOrAdmin,
    unlock: adminOnly,
    update: selfOrAdmin,
  },
  hooks: {
    beforeChange: [firstAccountIsAdmin],
    beforeDelete: [removePermissions],
  },
  fields: [
    // Email added by default
    {
      // Optional in the schema so accounts created before usernames existed stay valid.
      // Public sign-up requires it.
      name: 'username',
      type: 'text',
      unique: true,
      index: true,
      validate: (value: unknown) =>
        !value || (typeof value === 'string' && isValidUsername(value)) || INVALID_USERNAME,
    },
    {
      name: 'roles',
      type: 'select',
      hasMany: true,
      options: ['admin', 'user'],
      defaultValue: ['user'],
      required: true,
      saveToJWT: true,
      access: {
        create: adminOnly,
        update: adminOnly,
      },
    },
  ],
}
