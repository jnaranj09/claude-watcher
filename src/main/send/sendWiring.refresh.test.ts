// Main's send adapter over time (F18 final review F2, F12): the installed claude's version is read
// again once it is `SEND_VERSION_TTL_MS` old (claude auto-updates under a running app), off the
// send's own call; and a `/clear` while a send polls keeps that send on its terminal.
import { describe, expect, it } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import { createVersionReads } from '../pty/claudeVersion'
import { createSendWiring, SEND_VERSION_TTL_MS, type SendWiringDeps } from './sendWiring'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

const FIRST = 'bbbbbbbb-0000-4000-8000-000000000001'
const AFTER_CLEAR = 'bbbbbbbb-0000-4000-8000-000000000002'
const PTY = 'term-7'
const LINE = 'next task'
const PASTE = `\x1b[200~${LINE}\x1b[201~`

/** One scripted card on one terminal over the fake claude; `onWrite` sees each send write. */
function rig(opts: { probe: () => string | null; onWrite?: (data: string) => void }): {
  deps: SendWiringDeps
  writes: string[]
  bound: { id: string }
  cards: Map<string, Partial<Session>>
  skew: { ms: number }
} {
  const fake = createFakeClaude()
  const clock = fastClock()
  const versions = createVersionReads(opts.probe)
  versions.read() // the launch gate's own read at the first launch
  const r = {
    writes: [] as string[],
    bound: { id: FIRST },
    cards: new Map<string, Partial<Session>>([[FIRST, { scripted: true, status: 'YourTurn' }]]),
    skew: { ms: 0 }
  }
  const deps: SendWiringDeps = {
    hub: () => ({
      terminalIdFor: (id) => (id === r.bound.id ? PTY : null),
      sessionIdForTerminal: (id) => (id === PTY ? r.bound.id : null),
      getSession: (id) => r.cards.get(id) as Session | undefined,
      questionOpenFor: () => false
    }),
    terminals: () => ({
      readScreen: (_id, cb) => {
        while (fake.step());
        fake.draw()
        cb(fake.screen())
      },
      writeSend: (_id, data) => {
        r.writes.push(data)
        fake.write(data)
        opts.onWrite?.(data)
        return true
      }
    }),
    operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
    version: versions,
    timers: { ...clock, now: () => clock.now() + r.skew.ms },
    log: () => {}
  }
  return { deps, ...r }
}

describe('the send adapter reads the claude version again', () => {
  it('after the time limit: a claude updated to an untested version is claude_untested', async () => {
    let installed = '2.1.354 (Claude Code)'
    let probes = 0
    const r = rig({
      probe: () => {
        probes += 1
        return installed
      }
    })
    const wiring = createSendWiring(r.deps)
    expect(await wiring.sendToSession(FIRST, LINE)).toEqual({ ok: true })
    // claude auto-updates; the next send comes after the time limit.
    installed = '2.2.0 (Claude Code)'
    r.skew.ms = SEND_VERSION_TTL_MS
    await wiring.sendToSession(FIRST, LINE)
    expect(probes).toBe(2)
    expect(await wiring.sendToSession(FIRST, LINE)).toEqual({ ok: false, code: 'claude_untested' })
    wiring.dispose()
  })

  it('within the time limit: no probe runs again', async () => {
    let probes = 0
    const r = rig({
      probe: () => {
        probes += 1
        return '2.1.354 (Claude Code)'
      }
    })
    const wiring = createSendWiring(r.deps)
    expect(await wiring.sendToSession(FIRST, LINE)).toEqual({ ok: true })
    r.skew.ms = SEND_VERSION_TTL_MS - 60_000
    expect(await wiring.sendToSession(FIRST, LINE)).toEqual({ ok: true })
    expect(probes).toBe(1)
    wiring.dispose()
  })

  it('the probe runs on a timer, never inside the send call itself', async () => {
    let probes = 0
    const r = rig({
      probe: () => {
        probes += 1
        return '2.1.354 (Claude Code)'
      }
    })
    const wiring = createSendWiring(r.deps)
    await wiring.sendToSession(FIRST, LINE)
    r.skew.ms = SEND_VERSION_TTL_MS
    const pending = wiring.sendToSession(FIRST, LINE)
    expect(probes).toBe(1)
    await pending
    expect(probes).toBe(2)
    wiring.dispose()
  })
})

describe('a send in flight across a /clear', () => {
  it('a /clear during the poll keeps the send on its terminal: Enter on the exact text', async () => {
    const r = rig({
      probe: () => '2.1.354 (Claude Code)',
      onWrite: (data) => {
        if (data !== PASTE) return
        // claude rebinds the terminal to a new id while the send waits for the box.
        r.bound.id = AFTER_CLEAR
        r.cards.clear()
        r.cards.set(AFTER_CLEAR, { scripted: true, status: 'WaitingForInput' })
      }
    })
    const wiring = createSendWiring(r.deps)
    expect(await wiring.sendToSession(FIRST, LINE)).toEqual({ ok: true })
    expect(r.writes).toEqual([PASTE, '\r'])
    wiring.dispose()
  })
})
