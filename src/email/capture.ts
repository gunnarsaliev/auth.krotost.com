import { randomBytes } from 'crypto'
import { mkdirSync, writeFileSync } from 'fs'
import path from 'path'
import type { EmailAdapter } from 'payload'

export interface CapturedEmail {
  to: string
  subject: string
  html: string
  text: string
}

// Next.js can load this module once per route bundle, so the list lives on globalThis.
const globalForCapture = globalThis as typeof globalThis & { __capturedEmails?: CapturedEmail[] }

function store(): CapturedEmail[] {
  return (globalForCapture.__capturedEmails ??= [])
}

export function capturedEmails(): CapturedEmail[] {
  return [...store()]
}

export function clearCapturedEmails(): void {
  store().length = 0
}

function address(value: unknown): string {
  if (Array.isArray(value)) return value.map(address).join(', ')
  if (value && typeof value === 'object' && 'address' in value) return String(value.address)
  return typeof value === 'string' ? value : ''
}

interface CaptureOptions {
  captureDir?: string
  defaultFromAddress: string
  defaultFromName: string
  logLinks: boolean
}

/** Development and tests only: keeps emails instead of sending them. */
export function captureAdapter(options: CaptureOptions): EmailAdapter {
  return ({ payload }) => ({
    name: 'capture',
    defaultFromAddress: options.defaultFromAddress,
    defaultFromName: options.defaultFromName,
    sendEmail: async (message) => {
      const email: CapturedEmail = {
        to: address(message.to),
        subject: String(message.subject ?? ''),
        html: String(message.html ?? ''),
        text: String(message.text ?? ''),
      }
      store().push(email)

      if (options.captureDir) {
        mkdirSync(options.captureDir, { recursive: true })
        const file = `${Date.now()}-${randomBytes(4).toString('hex')}.json`
        writeFileSync(path.join(options.captureDir, file), JSON.stringify(email))
      }

      // Links carry tokens, so they are only ever logged in development.
      if (options.logLinks) {
        const link = /https?:\/\/\S+/.exec(email.text || email.html)?.[0]
        payload.logger.info({ msg: `Email to ${email.to}: ${email.subject}`, link })
      }
    },
  })
}
