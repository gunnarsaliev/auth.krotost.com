import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetEmail, resetLink, verificationEmail, verifyLink } from '@/email/templates'

beforeEach(() => vi.stubEnv('SERVER_URL', 'https://auth.krotost.com/'))
afterEach(() => vi.unstubAllEnvs())

describe('email links', () => {
  it('builds the verify link from SERVER_URL, never the request', () => {
    expect(verifyLink('t0k', 'https://app.test/callback')).toBe(
      'https://auth.krotost.com/verify?token=t0k&redirect=https%3A%2F%2Fapp.test%2Fcallback',
    )
    expect(verifyLink('t0k')).toBe('https://auth.krotost.com/verify?token=t0k')
  })

  it('builds the reset link', () => {
    expect(resetLink('r')).toBe('https://auth.krotost.com/reset-password?token=r')
  })
})

describe('email bodies', () => {
  it('verification email says what it does, 24 hours, and ignore-if-not-you', () => {
    const link = 'https://auth.krotost.com/verify?token=t'
    const { subject, html, text } = verificationEmail(link)
    expect(subject).toBe('Confirm your Krotost email')
    for (const body of [html, text]) {
      expect(body).toContain(link)
      expect(body).toMatch(/24 hours/)
      expect(body).toMatch(/ignore this email/i)
    }
  })

  it('reset email says 1 hour and ignore-if-not-you', () => {
    const link = 'https://auth.krotost.com/reset-password?token=r'
    const { subject, html, text } = resetEmail(link)
    expect(subject).toBe('Reset your Krotost password')
    for (const body of [html, text]) {
      expect(body).toContain(link)
      expect(body).toMatch(/1 hour/)
      expect(body).toMatch(/ignore this email/i)
    }
  })

  it('escapes the link in HTML', () => {
    const { html, text } = verificationEmail('https://auth.krotost.com/verify?token=t&redirect=x"y')
    expect(html).toContain('token=t&amp;redirect=x&quot;y')
    expect(html).not.toContain('x"y')
    expect(text).toContain('token=t&redirect=x"y')
  })
})
