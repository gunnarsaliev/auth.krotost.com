import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { capturedEmails, clearCapturedEmails } from '@/email/capture'
import config from '@/payload.config'
import type { User } from '@/payload-types'
import { __resetSendLimitsForTests } from '@/utilities/sendLimit'
import { issueVerification } from '@/utilities/verification'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))

const DOMAIN = '@verify-action-spec.test'
const ORIGIN = 'https://verify-action-spec.test'
const CALLBACK = `${ORIGIN}/callback`
const SLUG = 'verify-action-spec'
const LINK_USED = 'This link has already been used or has expired.'
const WINDOW_ENDED = 'This account wasn’t confirmed within 24 hours. Register again to continue.'
const RESEND_SENT = 'If that address is waiting to be confirmed, we’ve sent a new link.'

let payload: Payload
let counter = 0

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

async function redirectFrom(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) return error.url
    throw error
  }
  throw new Error('expected a redirect')
}

async function unverified(ageMs = 0): Promise<User> {
  counter += 1
  const user = await payload.create({
    collection: 'users',
    data: { email: `person${counter}${DOMAIN}`, password: 'verify-action-spec', roles: ['user'] },
    disableVerificationEmail: true,
  })
  if (ageMs) {
    await payload.db.updateOne({
      collection: 'users',
      id: user.id,
      data: { createdAt: new Date(Date.now() - ageMs).toISOString() },
      returning: false,
    })
  }
  return payload.findByID({ collection: 'users', id: user.id })
}

async function tokenOf(id: number): Promise<string> {
  const row = await payload.db.findOne<User>({ collection: 'users', where: { id: { equals: id } } })
  return row?._verificationToken as string
}

async function confirm(fields: Record<string, string>) {
  const { confirmEmailAction } = await import('@/app/(frontend)/verify/actions')
  return redirectFrom(() => confirmEmailAction(form(fields)))
}

async function resend(fields: Record<string, string>) {
  const { resendAction } = await import('@/app/(frontend)/verify/actions')
  return resendAction({}, form(fields))
}

function sentTo(user: User) {
  return capturedEmails().filter((email) => email.to === user.email)
}

/** Expands server components; client components keep their props for assertions. */
function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand)
  if (!node || typeof node !== 'object' || !('props' in node)) return node
  const { type, props } = node as { type: unknown; props: { children?: unknown } }
  if (typeof type === 'function') {
    if (/Form$/.test(type.name)) return { component: type.name, ...props }
    return expand(type(props))
  }
  return { ...props, children: expand(props.children) }
}

async function page(searchParams: Record<string, string>) {
  const { default: VerifyPage } = await import('@/app/(frontend)/verify/page')
  return JSON.stringify(expand(await VerifyPage({ searchParams: Promise.resolve(searchParams) })))
}

describe('/verify', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
    await payload.delete({ collection: 'apps', where: { slug: { equals: SLUG } } })
    await payload.create({
      collection: 'apps',
      data: { name: 'Verify spec', slug: SLUG, origins: [{ origin: ORIGIN }], scopes: ['email'] },
    })
  })
  afterAll(async () => {
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
    await payload.delete({ collection: 'apps', where: { slug: { equals: SLUG } } })
  })
  beforeEach(() => {
    clearCapturedEmails()
    __resetSendLimitsForTests()
    vi.restoreAllMocks()
  })

  it('confirming verifies and redirects to login with the app and verified=1', async () => {
    const user = await unverified()
    await issueVerification(payload, user)

    const target = await confirm({ token: await tokenOf(user.id), redirect: CALLBACK })

    expect(target).toBe(`/login?redirect=${encodeURIComponent(CALLBACK)}&verified=1`)
    const after = await payload.db.findOne<User>({ collection: 'users', where: { id: { equals: user.id } } })
    expect(after?._verified).toBe(true)
    expect(after?._verificationToken).toBeFalsy()
  })

  it('drops an invalid redirect', async () => {
    const user = await unverified()
    await issueVerification(payload, user)

    expect(await confirm({ token: await tokenOf(user.id), redirect: 'https://evil.test/x' })).toBe(
      '/login?verified=1',
    )
  })

  it('a used token shows the used-or-expired message', async () => {
    const user = await unverified()
    await issueVerification(payload, user)
    const token = await tokenOf(user.id)
    await confirm({ token })

    const target = await confirm({ token, redirect: CALLBACK })

    expect(target).toBe(`/verify?error=used&redirect=${encodeURIComponent(CALLBACK)}`)
    const rendered = await page({ error: 'used', redirect: CALLBACK })
    expect(rendered).toContain(LINK_USED)
    expect(rendered).toContain('ResendForm')
  })

  it('an old token after a resend shows the used-or-expired message', async () => {
    const user = await unverified()
    await issueVerification(payload, user)
    const old = await tokenOf(user.id)
    await issueVerification(payload, user)

    expect(await confirm({ token: old })).toBe('/verify?error=used')
    expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(false)
  })

  it('a token past the window shows WINDOW_ENDED and does not verify', async () => {
    const user = await unverified(25 * 60 * 60 * 1000)
    await issueVerification(payload, user)

    const target = await confirm({ token: await tokenOf(user.id), redirect: CALLBACK })

    expect(target).toBe(`/verify?error=expired&redirect=${encodeURIComponent(CALLBACK)}`)
    expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(false)
    const rendered = await page({ error: 'expired', redirect: CALLBACK })
    expect(rendered).toContain(WINDOW_ENDED)
    expect(rendered).toContain(`/signup?redirect=${encodeURIComponent(CALLBACK)}`)
    expect(rendered).not.toContain('ResendForm')
  })

  it('the page itself never verifies on GET, and shows a Confirm my email button', async () => {
    const user = await unverified()
    await issueVerification(payload, user)
    const token = await tokenOf(user.id)

    const rendered = await page({ token, redirect: CALLBACK })

    expect(rendered).toContain('Confirm my email')
    expect(rendered).toContain(token)
    expect((await payload.findByID({ collection: 'users', id: user.id }))._verified).toBe(false)
  })

  it('resend sends inside the window, carrying a valid redirect', async () => {
    const user = await unverified()

    expect(await resend({ email: user.email.toUpperCase(), redirect: CALLBACK })).toEqual({
      message: RESEND_SENT,
    })
    const [email] = sentTo(user)
    expect(email.text).toContain(`redirect=${encodeURIComponent(CALLBACK)}`)
  })

  it('resend sends nothing past the window, for verified accounts, or for unknown emails, and answers the same', async () => {
    const old = await unverified(25 * 60 * 60 * 1000)
    const done = await unverified()
    await payload.update({ collection: 'users', id: done.id, data: { _verified: true } })

    for (const email of [old.email, done.email, `nobody${DOMAIN}`]) {
      expect(await resend({ email })).toEqual({ message: RESEND_SENT })
    }
    expect(capturedEmails().filter((email) => email.to.endsWith(DOMAIN))).toHaveLength(0)
  })

  it('resend respects the sending limit and answers the same', async () => {
    const user = await unverified()

    expect(await resend({ email: user.email })).toEqual({ message: RESEND_SENT })
    expect(await resend({ email: user.email })).toEqual({ message: RESEND_SENT })
    expect(sentTo(user)).toHaveLength(1)
  })

  it('resend still answers RESEND_SENT when sending fails, and logs', async () => {
    const user = await unverified()
    vi.spyOn(payload, 'sendEmail').mockRejectedValueOnce(new Error('Resend down'))
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)

    expect(await resend({ email: user.email })).toEqual({ message: RESEND_SENT })
    expect(logged).toHaveBeenCalled()
  })
})
