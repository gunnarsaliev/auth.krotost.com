import type { CollectionConfig } from 'payload'

import { adminOnly } from '@/access/roles'

export const SCOPES = ['email', 'username'] as const

export const AppPermissions: CollectionConfig = {
  slug: 'app-permissions',
  access: {
    // Only the hub's own code records permissions, through the Local API.
    create: () => false,
    delete: adminOnly,
    read: adminOnly,
    update: () => false,
  },
  indexes: [{ fields: ['user', 'app'], unique: true }],
  fields: [
    {
      name: 'user',
      type: 'relationship',
      relationTo: 'users',
      required: true,
    },
    {
      name: 'app',
      type: 'relationship',
      relationTo: 'apps',
      required: true,
    },
    {
      name: 'scopes',
      type: 'select',
      hasMany: true,
      required: true,
      options: [...SCOPES],
    },
  ],
}
