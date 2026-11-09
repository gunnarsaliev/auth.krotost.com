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
vi.mock('next/headers.js', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('payload', () => ({ getPayload: vi.fn(async () => mocks.fake.payload) }))

const person = { id: 42, email: 'person@example.com', username: 'person_1' }

/** Expands components, so assertions see the whole page rather than a child's props. */
function expand(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(expand)
  if (!node || typeof node !== 'object' || !('props' in node)) return node
  const { type, props } = node as { type: unknown; props: { children?: unknown } }
  if (typeof type === 'function' && !/^[A-Z]/.test(type.name)) return expand(type(props))
  return { ...props, children: expand(props.children) }
}

async function render(searchParams: Record<string, string>) {
  const { default: LoginPage } = await import('@/app/(frontend)/login/page')
  try {
    return { html: JSON.stringify(expand(await LoginPage({ searchParams: Promise.resolve(searchParams) }))) }
  } catch (error) {
    if (error instanceof mocks.RedirectSignal) return { redirectedTo: error.url }
    throw error
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('NODE_ENV', 'test')
  for (const name of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) {
    vi.stubEnv(name, '')
  }
  mocks.fake = createFakePayload()
  mocks.fake.payload.auth.mockResolvedValue({ user: person })
  mocks.fake.permissions.push({ id: 1, user: 42, app: FAKE_APP.id, scopes: FAKE_APP.scopes })
})

afterEach(() => vi.unstubAllEnvs())

describe('/login with an existing hub session', () => {
  it('goes straight to the app for a verified account', async () => {
    const { redirectedTo } = await render({ redirect: FAKE_CALLBACK })
    expect(new URL(redirectedTo as string).searchParams.get('token')).toMatch(/^ott_/)
  })

  // Defence in depth: Payload's session check already drops sessions whose flag isn't truthy,
  // so in practice this branch is reached only if that ever changes.
  it('asks an unconfirmed account to confirm and issues no token', async () => {
    mocks.fake.verified.set(42, false)
    const { html, redirectedTo } = await render({ redirect: FAKE_CALLBACK })
    expect(redirectedTo).toBeUndefined()
    expect(html).toContain('Confirm your email to continue. Check your inbox for the link.')
  })
})

describe('/login without a session', () => {
  it('shows the confirmed notice after verifying', async () => {
    mocks.fake.payload.auth.mockResolvedValue({ user: null })
    const { html } = await render({ redirect: FAKE_CALLBACK, verified: '1' })
    expect(html).toContain('Email confirmed. Log in to continue.')
  })

  it('shows no notice otherwise', async () => {
    mocks.fake.payload.auth.mockResolvedValue({ user: null })
    const { html } = await render({ redirect: FAKE_CALLBACK })
    expect(html).not.toContain('Email confirmed')
  })

  it('shows the password-changed notice after a reset', async () => {
    mocks.fake.payload.auth.mockResolvedValue({ user: null })
    const { html } = await render({ reset: '1' })
    expect(html).toContain('Password changed. Log in with your new password.')
  })
})
