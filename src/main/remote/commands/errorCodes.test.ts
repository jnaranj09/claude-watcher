// Every error code a remote command can answer is a code the wire lists (`REMOTE_ERROR_CODES`):
// `runRpc` turns an unlisted one into `internal`, which would hide a real error from the phone. The
// codes are read out of the command sources (the handlers return them as literals), not copied by hand.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REMOTE_ERROR_CODES } from '../../../shared/remote/protocol'
import { REMOTE_ONLY_ERROR_CODES } from '../../../shared/schemas/api'
import { foldersRecentCommand } from './foldersRecent'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote } from '../test/testRemote'

const REMOTE_DIR = __dirname
const API_DIR = join(__dirname, '..', '..', 'api', 'commands')
/** The command sources a phone can reach: this folder, and the two HTTP commands it includes. */
const SOURCES = [
  ...readdirSync(REMOTE_DIR)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'index.ts')
    .map((f) => join(REMOTE_DIR, f)),
  join(API_DIR, 'templatesList.ts'),
  join(API_DIR, 'workspacesList.ts')
]

/** `code: 'x'` in a handler's `{ ok: false, ... }` result. */
function answeredCodes(file: string): string[] {
  return [...readFileSync(file, 'utf8').matchAll(/\bcode:\s*'([a-z_]+)'/g)].map((m) => m[1] ?? '')
}

describe('remote commands: every answered error code is on the wire list', () => {
  const answered = SOURCES.flatMap((f) => answeredCodes(f).map((code) => ({ code, file: f })))

  it('finds the codes (the scan is not blind)', () => {
    expect(answered.length).toBeGreaterThan(5)
    expect(new Set(answered.map((a) => a.code))).toContain('not_dead')
  })

  it.each([...new Set(answered.map((a) => a.code))])('%s is in REMOTE_ERROR_CODES', (code) => {
    expect(REMOTE_ERROR_CODES as readonly string[]).toContain(code)
  })

  it('every remote-only API code is on the wire list', () => {
    for (const code of REMOTE_ONLY_ERROR_CODES) expect(REMOTE_ERROR_CODES).toContain(code)
  })
})

describe('a code the wire does not list', () => {
  it('reaches the phone as internal and is logged with the command and the code', async () => {
    const logs: string[] = []
    const unlisted = {
      ...foldersRecentCommand,
      handler: async () => ({
        ok: false as const,
        status: 500 as const,
        code: 'spawn_timeout' as const
      })
    }
    const rig = await startTestRemote({
      context: makeFakeContext().ctx,
      commands: [unlisted],
      log: (m) => void logs.push(m)
    })
    try {
      const r = await rig.rpc('folders.recent')
      expect(r).toMatchObject({ ok: false, status: 500, code: 'internal' })
      expect(logs.join('\n')).toContain(
        'code=error_code_unlisted command=folders.recent answered=spawn_timeout'
      )
    } finally {
      rig.stop()
    }
  })
})
