import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createFakePayload, FAKE_APP, FAKE_CALLBACK } from '../helpers/fakePayload'

const mocks = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(public url: string) {
      super(`NEXT_REDIRECT:${url}`)
    }
  }
  return {
    RedirectSignal,
    fake: undefined as unknown as ReturnType<typeof createFakePayload>,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url)
    }),
  }
})

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('next/headers.js', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', () => ({ getPayload: vi.fn(async () => mocks.fake.payload) }))

const person = { id: 42, email: 'person@example.com', username: 'person_1' }
const LOGIN = `/login?redirect=${encodeURIComponent(FAKE_CALLBACK)}`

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

async function allow(fields: Record<string, string> = { redirect: FAKE_CALLBACK }) {
  const { allowAction } = await import('@/app/(frontend)/authorize/actions')
  return redirectFrom(() => allowAction(form(fields)))
}

async function deny(fields: Record<string, string> = { redirect: FAKE_CALLBACK }) {
  const { denyAction } = await import('@/app/(frontend)/authorize/actions')
  return redirectFrom(() => denyAction(form(fields)))
}

/** Expands components, so assertions see the whole page rather than a child's props. */
function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand)
  if (!node || typeof node !== 'object' || !('props' in node)) return node

  const { type, props } = node as { type: unknown; props: { children?: unknown } }
  if (typeof type === 'function') return expand(type(props))

  return { ...props, children: expand(props.children) }
}

async function page(redirect?: string, error?: string) {
  const { default: AuthorizePage } = await import('@/app/(frontend)/authorize/page')
  return expand(await AuthorizePage({ searchParams: Promise.resolve({ redirect, error }) }))
}

function signedIn() {
  mocks.fake.payload.auth.mockResolvedValue({ user: person })
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('NODE_ENV', 'test')
  for (const name of [
    'UPSTASH_REDIS_REST_URL',
    'UPSTASH_REDIS_REST_TOKEN',
    'KV_REST_API_URL',
    'KV_REST_API_TOKEN',
  ]) {
    vi.stubEnv(name, '')
  }
  mocks.fake = createFakePayload()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('/authorize page', () => {
  it('sends a person with no session to log in', async () => {
    expect(await redirectFrom(() => page(FAKE_CALLBACK))).toBe(LOGIN)
  })

  it.each(['https://evil.test/callback', undefined])(
    'refuses the redirect %s and shows no buttons',
    async (redirect) => {
      signedIn()

      const rendered = JSON.stringify(await page(redirect))

      expect(rendered).toContain('This sign-in link is not valid.')
      expect(rendered).not.toContain('Allow')
    },
  )

  it('passes straight through when permission is already on record', async () => {
    signedIn()
    mocks.fake.permissions.push({ id: 1, user: 42, app: FAKE_APP.id, scopes: FAKE_APP.scopes })

    const target = new URL(await redirectFrom(() => page(FAKE_CALLBACK)))

    expect(target.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('names the app and what it asks for', async () => {
    signedIn()

    const rendered = JSON.stringify(await page(FAKE_CALLBACK))

    expect(rendered).toContain('App Two')
    expect(rendered).toContain('Email address')
    expect(rendered).toContain('Username')
    expect(rendered).toContain('Allow')
    expect(rendered).toContain("Don't allow")
  })
})

describe('Allow', () => {
  it('records the permission and returns to the app with a token', async () => {
    signedIn()

    const target = new URL(await allow())

    expect(target.origin + target.pathname).toBe(FAKE_CALLBACK)
    expect(target.searchParams.get('token')).toMatch(/^ott_/)
    expect(mocks.fake.permissions).toMatchObject([{ user: 42, app: FAKE_APP.id }])
  })

  it('ignores who and what the form claims', async () => {
    signedIn()

    await allow({
      redirect: FAKE_CALLBACK,
      user: '999',
      userId: '999',
      scopes: 'admin',
      app: '123',
    })

    expect(mocks.fake.permissions).toMatchObject([
      { user: 42, app: FAKE_APP.id, scopes: FAKE_APP.scopes },
    ])
  })

  it('leaves one row and still returns to the app when submitted twice', async () => {
    signedIn()

    const first = new URL(await allow())
    const second = new URL(await allow())

    expect(mocks.fake.permissions).toHaveLength(1)
    expect(first.searchParams.get('token')).toMatch(/^ott_/)
    expect(second.searchParams.get('token')).toMatch(/^ott_/)
  })

  it('goes to log in, keeping the way back, when the session has expired', async () => {
    expect(await allow()).toBe(LOGIN)
    expect(mocks.fake.permissions).toHaveLength(0)
  })

  it('refuses a redirect that is not a registered app', async () => {
    signedIn()

    const target = await allow({ redirect: 'https://evil.test/callback' })

    expect(target).toBe(`/login?redirect=${encodeURIComponent('https://evil.test/callback')}`)
    expect(mocks.fake.permissions).toHaveLength(0)
  })

  it('shows the unavailable message if recording fails', async () => {
    signedIn()
    mocks.fake.failPermissionWrites.value = true

    expect(await allow()).toBe(
      `/authorize?redirect=${encodeURIComponent(FAKE_CALLBACK)}&error=unavailable`,
    )
    expect(JSON.stringify(await page(FAKE_CALLBACK, 'unavailable'))).toContain(
      'Sign-in is temporarily unavailable, please try again.',
    )
  })
})

describe('unverified accounts', () => {
  it('Allow records nothing and shows the confirm-email message', async () => {
    signedIn()
    mocks.fake.verified.set(42, false)

    const target = await allow()

    expect(target).toBe(`/authorize?redirect=${encodeURIComponent(FAKE_CALLBACK)}&error=unverified`)
    expect(mocks.fake.permissions).toHaveLength(0)
    expect(JSON.stringify(await page(FAKE_CALLBACK, 'unverified'))).toContain(
      'Confirm your email to continue. Check your inbox for the link.',
    )
  })

  it('the page shows the confirm-email message and no Allow button', async () => {
    signedIn()
    mocks.fake.verified.set(42, null)

    const rendered = JSON.stringify(await page(FAKE_CALLBACK))

    expect(rendered).toContain('Confirm your email to continue. Check your inbox for the link.')
    expect(rendered).not.toContain('Allow')
  })
})

describe("Don't allow", () => {
  it('records nothing and returns with access_denied and no token', async () => {
    signedIn()

    const target = new URL(await deny())

    expect(target.origin + target.pathname).toBe(FAKE_CALLBACK)
    expect(target.searchParams.get('error')).toBe('access_denied')
    expect(target.searchParams.has('token')).toBe(false)
    expect(mocks.fake.permissions).toHaveLength(0)
  })

  it('keeps existing query parameters but drops a token already on the link', async () => {
    signedIn()

    const target = new URL(await deny({ redirect: `${FAKE_CALLBACK}?state=abc&token=ott_x` }))

    expect(target.searchParams.get('state')).toBe('abc')
    expect(target.searchParams.has('token')).toBe(false)
  })

  it('will not send anyone to an unregistered app', async () => {
    signedIn()

    expect(await deny({ redirect: 'https://evil.test/callback' })).toBe(
      `/login?redirect=${encodeURIComponent('https://evil.test/callback')}`,
    )
  })
})
