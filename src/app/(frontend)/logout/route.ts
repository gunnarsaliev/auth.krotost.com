import config from '@payload-config'
import { logout } from '@payloadcms/next/auth'
import { redirect } from 'next/navigation'

import { isAllowedRedirect } from '@/utilities/redirects'

// GET so client apps can send the browser here: /logout?redirect=<app>/login
export async function GET(request: Request): Promise<never> {
  const redirectParam = new URL(request.url).searchParams.get('redirect')

  // Removes this session from user.sessions and deletes the payload-token cookie.
  await logout({ config })

  redirect(isAllowedRedirect(redirectParam) ? redirectParam : '/login')
}
