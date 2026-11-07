import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { capturedEmails, clearCapturedEmails } from '@/email/capture'
import { verifyLink } from '@/email/templates'
import config from '@/payload.config'
import type { User } from '@/payload-types'
import {
  findByVerificationToken,
  findUserByEmail,
  isDeletableUnverified,
  isUnverified,
  issueVerification,
  VERIFY_WINDOW_MS,
  withinWindow,
} from '@/utilities/verification'

const DOMAIN = '@verification-spec.test'
let payload: Payload

async function token(id: number): Promise<string> {
  const row = await payload.db.findOne<User>({ collection: 'users', where: { id: { equals: id } } })
  return row?._verificationToken as string
}

describe('verification rules', () => {
  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
  })
  afterAll(async () => {
    await payload.delete({ collection: 'users', where: { email: { contains: DOMAIN } } })
  })
  beforeEach(() => clearCapturedEmails())

  it('the window is 24 hours', () => {
    expect(VERIFY_WINDOW_MS).toBe(24 * 60 * 60 * 1000)
  })

  it('withinWindow is true at 23h59m and false at 24h', () => {
    const now = Date.parse('2026-11-07T12:00:00.000Z')
    const at = (ms: number) => ({ createdAt: new Date(now - ms).toISOString() })
    expect(withinWindow(at(VERIFY_WINDOW_MS - 60_000), now)).toBe(true)
    expect(withinWindow(at(VERIFY_WINDOW_MS), now)).toBe(false)
  })

  it('isUnverified only for exactly false', () => {
    expect([false, null, undefined, true].map((v) => isUnverified({ _verified: v }))).toEqual([
      true,
      false,
      false,
      false,
    ])
  })

  it('isDeletableUnverified refuses any role beyond user', () => {
    expect(isDeletableUnverified({ _verified: false, roles: ['user'] })).toBe(true)
    expect(isDeletableUnverified({ _verified: false, roles: ['user', 'admin'] })).toBe(false)
    expect(isDeletableUnverified({ _verified: null, roles: ['user'] })).toBe(false)
    expect(isDeletableUnverified({ _verified: true, roles: ['user'] })).toBe(false)
  })

  it('issueVerification replaces the token and emails the new link', async () => {
    const user = await payload.create({
      collection: 'users',
      data: { email: `issue${DOMAIN}`, password: 'verification-spec', roles: ['user'] },
      disableVerificationEmail: true,
    })
    const redirect = 'https://app.test/callback'

    await issueVerification(payload, user, redirect)
    const first = await token(user.id)
    await issueVerification(payload, user, redirect)
    const second = await token(user.id)

    expect(first).not.toBe(second)
    expect(await findByVerificationToken(payload, first)).toBeNull()
    expect((await findByVerificationToken(payload, second))?.id).toBe(user.id)
    const sent = capturedEmails().filter((email) => email.to === `issue${DOMAIN}`)
    expect(sent).toHaveLength(2)
    expect(sent[1].text).toContain(verifyLink(second, redirect))
  })

  it('findByVerificationToken ignores an empty token', async () => {
    expect(await findByVerificationToken(payload, '')).toBeNull()
  })

  it('findUserByEmail ignores case and spaces', async () => {
    const user = await payload.create({
      collection: 'users',
      data: { email: `cased${DOMAIN}`, password: 'verification-spec', roles: ['user'] },
      disableVerificationEmail: true,
    })
    expect((await findUserByEmail(payload, `  CASED${DOMAIN.toUpperCase()} `))?.id).toBe(user.id)
    expect(await findUserByEmail(payload, `nobody${DOMAIN}`)).toBeNull()
  })
})
