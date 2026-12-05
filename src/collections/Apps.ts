import type { CollectionBeforeDeleteHook, CollectionConfig } from 'payload'

import { adminOnly } from '@/access/roles'

import { isNativeRedirectUri } from '@/utilities/redirects'

import { SCOPES } from './AppPermissions'

const EXACT_ORIGIN =
  'Enter an exact origin, like https://app.example.com, with no path, or a mobile redirect URI, like myapp://callback.'

function isExactOrigin(value: unknown): boolean {
  if (typeof value !== 'string') return false

  try {
    return new URL(value).origin === value
  } catch {
    return false
  }
}

const removePermissions: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await req.payload.delete({
    collection: 'app-permissions',
    where: { app: { equals: id } },
    req,
  })
}

export const Apps: CollectionConfig = {
  slug: 'apps',
  admin: {
    useAsTitle: 'name',
  },
  access: {
    create: adminOnly,
    delete: adminOnly,
    read: adminOnly,
    update: adminOnly,
  },
  hooks: {
    beforeDelete: [removePermissions],
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      // Used as the token audience, so it should never change once an app is live.
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
    },
    {
      name: 'origins',
      type: 'array',
      required: true,
      minRows: 1,
      validate: async (rows, { id, req }) => {
        const origins = ((rows as { origin?: unknown }[] | null) ?? []).map((row) => row.origin)

        if (origins.length === 0) return 'At least one origin is required.'
        if (!origins.every((value) => isExactOrigin(value) || isNativeRedirectUri(value))) {
          return EXACT_ORIGIN
        }

        const { totalDocs } = await req.payload.count({
          req,
          collection: 'apps',
          where: {
            'origins.origin': { in: origins as string[] },
            ...(id ? { id: { not_equals: id } } : {}),
          },
        })

        return totalDocs === 0 || 'That origin already belongs to another app.'
      },
      fields: [
        {
          name: 'origin',
          type: 'text',
          required: true,
          admin: {
            description:
              'A web origin (https://app.example.com), or a mobile app redirect URI (myapp://callback). Mobile apps must use PKCE.',
          },
        },
      ],
    },
    {
      name: 'scopes',
      type: 'select',
      hasMany: true,
      required: true,
      options: [...SCOPES],
      // Downstream auto-provisioning needs the email, so every app must ask for it.
      validate: (value: unknown) =>
        (Array.isArray(value) && value.includes('email')) || 'Every app must ask for email.',
    },
  ],
}
