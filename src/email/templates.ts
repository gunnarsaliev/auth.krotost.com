function serverURL(): string {
  return (process.env.SERVER_URL || '').replace(/\/+$/, '')
}

/** Links are built from SERVER_URL, never from the request's host. */
export function verifyLink(token: string, redirect?: string): string {
  const params = new URLSearchParams({ token })
  if (redirect) params.set('redirect', redirect)
  return `${serverURL()}/verify?${params.toString()}`
}

export function resetLink(token: string): string {
  return `${serverURL()}/reset-password?${new URLSearchParams({ token }).toString()}`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

interface Email {
  subject: string
  html: string
  text: string
}

function build(subject: string, lines: string[], action: string, link: string): Email {
  const safeLink = escapeHtml(link)
  const html = `<!doctype html>
<html>
  <body style="font-family: sans-serif; line-height: 1.5;">
    ${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n    ')}
    <p><a href="${safeLink}">${escapeHtml(action)}</a></p>
    <p>If the button doesn't work, copy this address into your browser:<br>${safeLink}</p>
  </body>
</html>`
  const text = `${lines.join('\n\n')}\n\n${action}: ${link}\n`
  return { subject, html, text }
}

export function verificationEmail(link: string): Email {
  return build(
    'Confirm your Krotost email',
    [
      'Confirm your email address to finish creating your Krotost account.',
      'The link works for 24 hours from when the account was created.',
      "If you didn't create a Krotost account, ignore this email.",
    ],
    'Confirm my email',
    link,
  )
}

export function resetEmail(link: string): Email {
  return build(
    'Reset your Krotost password',
    [
      'Someone asked to reset the password for your Krotost account.',
      'The link works for 1 hour.',
      "If you didn't ask for this, ignore this email. Your password won't change.",
    ],
    'Set a new password',
    link,
  )
}
