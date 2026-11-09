import { addDataAndFileToRequest, headersWithCors } from 'payload'
import type {
  CollectionBeforeChangeHook,
  CollectionBeforeDeleteHook,
  CollectionConfig,
} from 'payload'

import { adminOnly, selfOrAdmin } from '@/access/roles'
import { resetEmail, resetLink, verificationEmail, verifyLink } from '@/email/templates'
import { allowEmailSend } from '@/utilities/sendLimit'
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
    // Payload refuses login when _verified is false. The hub's gate also requires exactly true.
    verify: {
      generateEmailSubject: () => verificationEmail('').subject,
      generateEmailHTML: ({ token }) => verificationEmail(verifyLink(token)).html,
    },
    forgotPassword: {
      expiration: 60 * 60 * 1000,
      generateEmailSubject: () => resetEmail('').subject,
      generateEmailHTML: (args) => resetEmail(resetLink(args?.token ?? '')).html,
    },
  },
  // Payload's own verify route has no time limit, so the hub's /verify page is the only way in.
  // Custom endpoints are matched before Payload's.
  endpoints: [
    {
      path: '/verify/:id',
      method: 'post',
      handler: () => Response.json({ success: false, error: 'Not found' }, { status: 403 }),
    },
    // Payload's own route only waits 15 seconds between requests. This one applies the hub's
    // limits, and answers the same way whether or not an email was sent. The admin panel's
    // forgot-password page uses it too.
    {
      path: '/forgot-password',
      method: 'post',
      handler: async (req) => {
        await addDataAndFileToRequest(req)
        const email = typeof req.data?.email === 'string' ? req.data.email.trim().toLowerCase() : ''

        if (email && (await allowEmailSend(email))) {
          try {
            await req.payload.forgotPassword({ collection: 'users', data: { email }, req })
          } catch (error) {
            req.payload.logger.error({ err: error, msg: 'Could not send password reset email' })
          }
        }

        return Response.json(
          { message: req.t('general:success') },
          { headers: headersWithCors({ headers: new Headers(), req }), status: 200 },
        )
      },
    },
  ],
  // Nothing uses GraphQL writes on accounts, and they include Payload's unlimited verifyEmail.
  graphQL: {
    disableMutations: true,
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
    // Merged into Payload's email field. Ordinary users can't change their email: an unverified
    // change would undo the proof, and there's no account page to confirm a new one.
    {
      name: 'email',
      type: 'email',
      access: {
        update: adminOnly,
      },
    },
    // Merged into Payload's verified flag, whose default lets any signed-in user set it.
    {
      name: '_verified',
      type: 'checkbox',
      access: {
        read: adminOnly,
        create: adminOnly,
        update: adminOnly,
      },
    },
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
