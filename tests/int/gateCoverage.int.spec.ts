import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(process.cwd(), 'src')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) ? [full] : []
  })
}

describe('permission gate coverage', () => {
  it('leaves appGate.ts as the only code that can issue a token', () => {
    const callers = sourceFiles(SRC)
      .filter((file) =>
        /\b(issueRedirect|signCentralToken|createOtt)\b/.test(readFileSync(file, 'utf8')),
      )
      .map((file) => path.relative(SRC, file))
      .sort()

    expect(callers).toEqual([
      'utilities/appGate.ts',
      'utilities/issueRedirect.ts',
      'utilities/jwt.ts',
      'utilities/ottStore.ts',
    ])
  })
})
