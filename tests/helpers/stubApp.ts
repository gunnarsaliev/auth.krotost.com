import { createServer } from 'http'

/**
 * A real local server standing in for a client app. Playwright's route stubs don't catch the
 * target of a redirect, so a stubbed URL would reach the real app.
 */
export async function startStubApp(
  port: number,
): Promise<{ origin: string; requests: string[]; stop(): Promise<void> }> {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.url ?? '')
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<p>stub app</p>')
  })

  await new Promise<void>((resolve) => server.listen(port, 'localhost', resolve))

  return {
    origin: `http://localhost:${port}`,
    requests,
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
