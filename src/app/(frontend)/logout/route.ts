import config from '@payload-config'
import { cookies as getCookies, headers as getHeaders } from 'next/headers'
import { redirect } from 'next/navigation'
import { createLocalReq, getPayload, logoutOperation } from 'payload'

import { isRegisteredNativeRedirect } from '@/utilities/apps'
import { signOutHeaders } from '@/utilities/navigationHeaders'
import { isAllowedRedirect } from '@/utilities/redirects'

// GET so client apps can send the browser here: /logout?redirect=<app>/login, or a mobile
// app's registered redirect URI
export async function GET(request: Request): Promise<never> {
  const redirectParam = new URL(request.url).searchParams.get('redirect')
  const payload = await getPayload({ config })

  try {
    const { user } = await payload.auth({ headers: signOutHeaders(await getHeaders()) })

    if (user) {
      await logoutOperation({
        collection: payload.collections[user.collection as 'users'],
        req: await createLocalReq({ user }, payload),
      })
    }
  } catch (error) {
    payload.logger.error({ err: error, msg: 'Could not end the session' })
  }

  // Not done by logoutOperation, and needed even if the steps above failed.
  ;(await getCookies()).delete(`${payload.config.cookiePrefix}-token`)

  if (isAllowedRedirect(redirectParam)) redirect(redirectParam)

  let native = false
  try {
    native = await isRegisteredNativeRedirect(payload, redirectParam)
  } catch (error) {
    payload.logger.error({ err: error, msg: 'Could not check the sign-out redirect' })
  }

  redirect(native && redirectParam ? redirectParam : '/login')
}
