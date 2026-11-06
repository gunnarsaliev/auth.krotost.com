import { createServer } from 'http'

/**
 * A real local server standing in for a client app. Playwright's route stubs don't catch the
 * target of a redirect, so a stubbed URL would reach the real app.
 */
export async function startStubApp(
  port: number,
  host = 'localhost',
): Promise<{ origin: string; requests: string[]; stop(): Promise<void> }> {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.url ?? '')
    res.writeHead(200, { 'Content-Type': 'text/html' })
    // ?link=<url> renders a real link, so a test can leave this site by clicking like a person.
    const link = new URL(req.url ?? '/', `http://${host}`).searchParams.get('link')
    res.end(link ? `<a href="${link.replace(/"/g, '&quot;')}">continue</a>` : '<p>stub app</p>')
  })

  await new Promise<void>((resolve) => server.listen(port, host, resolve))

  return {
    origin: `http://${host}:${port}`,
    requests,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        // Browser pages still open would otherwise hold the server open.
        server.closeAllConnections()
      }),
  }
}
