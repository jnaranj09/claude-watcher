import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isRunnable } from './runnable'

describe('isRunnable per platform', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'runnable-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  function file(name: string): string {
    const p = join(dir, name)
    writeFileSync(p, 'x', { mode: 0o644 })
    return p
  }

  it.each(['a.js', 'a.py', 'a.pyw', 'a.hta', 'a.reg', 'a.url', 'a.diagcab'])(
    '%s is runnable on win32, not on linux (mode 0o644)',
    async (name) => {
      const p = file(name)
      expect(await isRunnable(p, 'win32')).toBe(true)
      expect(await isRunnable(p, 'linux')).toBe(false)
    }
  )

  it.each(['a.workflow', 'a.fileloc', 'a.terminal', 'a.pkg', 'a.dmg', 'a.scpt'])(
    '%s is runnable on darwin, not on linux',
    async (name) => {
      const p = file(name)
      expect(await isRunnable(p, 'darwin')).toBe(true)
      expect(await isRunnable(p, 'linux')).toBe(false)
    }
  )

  it('windows types do not leak to darwin and macOS types not to win32', async () => {
    expect(await isRunnable(file('b.py'), 'darwin')).toBe(false)
    expect(await isRunnable(file('b.workflow'), 'win32')).toBe(false)
  })

  it('the common launcher types are runnable everywhere', async () => {
    for (const platform of ['linux', 'win32', 'darwin'] as const) {
      expect(await isRunnable(file('c.jar'), platform)).toBe(true)
    }
  })

  it('defaults to the running platform', async () => {
    expect(await isRunnable(file('d.jar'))).toBe(true)
  })
})
