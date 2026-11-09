import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createEmailAdapter } from '@/email/adapter'
import { capturedEmails, clearCapturedEmails } from '@/email/capture'

const fakePayload = { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } } as never
const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv

afterEach(() => clearCapturedEmails())

describe('createEmailAdapter', () => {
  it('uses Resend when RESEND_API_KEY is set', () => {
    const adapter = createEmailAdapter(env({ NODE_ENV: 'production', RESEND_API_KEY: 're_x' }))
    expect(adapter({ payload: fakePayload }).name).toBe('resend-rest')
  })

  it('refuses to start in production without a key', () => {
    expect(() => createEmailAdapter(env({ NODE_ENV: 'production', RESEND_API_KEY: '' }))).toThrow(
      /RESEND_API_KEY/,
    )
  })

  it('captures in tests instead of sending', async () => {
    const adapter = createEmailAdapter(env({ NODE_ENV: 'test' }))({ payload: fakePayload })
    await adapter.sendEmail({ to: 'a@b.test', subject: 'S', html: '<a href="x">x</a>', text: 'x' })
    expect(adapter.name).toBe('capture')
    expect(capturedEmails()).toEqual([
      expect.objectContaining({ to: 'a@b.test', subject: 'S', text: 'x' }),
    ])
  })

  it('writes captured emails to EMAIL_CAPTURE_DIR when set', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'capture-spec-'))
    try {
      const adapter = createEmailAdapter(env({ NODE_ENV: 'test', EMAIL_CAPTURE_DIR: dir }))({
        payload: fakePayload,
      })
      await adapter.sendEmail({ to: 'c@d.test', subject: 'T', html: '<p>h</p>', text: 't' })
      const files = readdirSync(dir).filter((file) => file.endsWith('.json'))
      expect(files).toHaveLength(1)
      expect(JSON.parse(readFileSync(path.join(dir, files[0]), 'utf8'))).toMatchObject({
        to: 'c@d.test',
        subject: 'T',
        html: '<p>h</p>',
        text: 't',
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('uses EMAIL_FROM, defaulting to office@mail.krotost.com', () => {
    const fallback = createEmailAdapter(env({ NODE_ENV: 'test' }))({ payload: fakePayload })
    const custom = createEmailAdapter(env({ NODE_ENV: 'test', EMAIL_FROM: 'hi@krotost.com' }))({
      payload: fakePayload,
    })
    const resend = createEmailAdapter(
      env({ NODE_ENV: 'production', RESEND_API_KEY: 're_x', EMAIL_FROM: 'hi@krotost.com' }),
    )({ payload: fakePayload })
    expect(fallback.defaultFromAddress).toBe('office@mail.krotost.com')
    expect(fallback.defaultFromName).toBe('Krotost')
    expect(custom.defaultFromAddress).toBe('hi@krotost.com')
    expect(resend.defaultFromAddress).toBe('hi@krotost.com')
  })
})
