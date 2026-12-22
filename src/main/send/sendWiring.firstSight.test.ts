// The launch gate keeps an OK `claude --version` answer for the whole run, so the first send may
// see a reading days old (F18 residual R-1). The send adapter treats it as stale: the first send
// uses it (no send waits for a probe) and starts the non-blocking refresh at once; when that
// answers with an untested version, the next send is `claude_untested`.
import { describe, expect, it } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import { createVersionReads } from '../pty/claudeVersion'
import { createSendWiring } from './sendWiring'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

const SID = 'abababab-0000-4000-8000-000000000001'
const TID = 'term-old'

describe('a days-old version reading at the first send', () => {
  it('the first send keeps it; the refresh it starts answers 2.2.0; the next send is claude_untested', async () => {
    let installed = '2.1.354 (Claude Code)'
    const versions = createVersionReads(
      () => installed,
      () => Promise.resolve(installed)
    )
    versions.read() // the launch gate's read, days before any send
    installed = '2.2.0 (Claude Code)' // claude updated itself since
    const fake = createFakeClaude()
    const card: Partial<Session> = { scripted: true, status: 'YourTurn' }
    const wiring = createSendWiring({
      hub: () => ({
        terminalIdFor: () => TID,
        sessionIdForTerminal: () => SID,
        getSession: () => card as Session,
        questionOpenFor: () => false
      }),
      terminals: () => ({
        readScreen: (_id, cb) => {
          while (fake.step());
          fake.draw()
          cb(fake.screen())
        },
        writeSend: (_id, data) => (fake.write(data), true)
      }),
      operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
      version: versions,
      timers: fastClock(),
      log: () => {}
    })
    expect(await wiring.sendToSession(SID, 'first')).toEqual({ ok: true })
    expect(versions.last()).toBe('2.2.0 (Claude Code)')
    expect(await wiring.sendToSession(SID, 'second')).toEqual({
      ok: false,
      code: 'claude_untested'
    })
    wiring.dispose()
  })
})
