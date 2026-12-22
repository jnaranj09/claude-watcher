// The send adapter's version refresh never blocks main (F18 residual R-2): once the answer is
// `SEND_VERSION_TTL_MS` old it starts the non-blocking probe (`version.readAsync`) on a timer, a
// send settles while that probe is still running, a second refresh never starts while one is
// pending, and `dispose` cancels a refresh whose timer has not fired yet.
import { describe, expect, it } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import { createSendWiring, SEND_VERSION_TTL_MS, type SendWiringDeps } from './sendWiring'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

const ID = 'eeeeeeee-0000-4000-8000-000000000001'
const PTY = 'term-9'

/** A pending probe: `answer` settles it. */
interface Probe {
  calls: number
  answer: (raw: string | null) => void
}

function adapter(): { deps: SendWiringDeps; probe: Probe; skew: { ms: number } } {
  const fake = createFakeClaude()
  const clock = fastClock()
  const skew = { ms: 0 }
  const probe: Probe = { calls: 0, answer: () => {} }
  const card: Partial<Session> = { scripted: true, status: 'WaitingForInput' }
  const deps: SendWiringDeps = {
    hub: () => ({
      terminalIdFor: (id) => (id === ID ? PTY : null),
      sessionIdForTerminal: () => ID,
      getSession: () => card as Session,
      questionOpenFor: () => false
    }),
    terminals: () => ({
      writeSend: (_id, data) => (fake.write(data), true),
      readScreen: (_id, cb) => {
        while (fake.step());
        fake.draw()
        cb(fake.screen())
      }
    }),
    operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
    version: {
      last: () => '2.1.354 (Claude Code)',
      read: () => {
        throw new Error('the blocking probe must not run')
      },
      readAsync: () => {
        probe.calls += 1
        return new Promise((resolve) => (probe.answer = resolve))
      }
    },
    timers: { ...clock, now: () => clock.now() + skew.ms },
    log: () => {}
  }
  return { deps, probe, skew }
}

/** Let the timers this file's clock runs on (immediates) fire. */
const turns = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

describe('the version refresh is non-blocking', () => {
  it('a send settles while the refresh probe is still running', async () => {
    const a = adapter()
    const wiring = createSendWiring(a.deps)
    expect(await wiring.sendToSession(ID, 'one')).toEqual({ ok: true })
    a.skew.ms = SEND_VERSION_TTL_MS
    expect(await wiring.sendToSession(ID, 'two')).toEqual({ ok: true })
    expect(a.probe.calls).toBe(1) // started, never answered
    wiring.dispose()
  })

  it('a second refresh does not start while one is pending', async () => {
    const a = adapter()
    const wiring = createSendWiring(a.deps)
    await wiring.sendToSession(ID, 'one')
    a.skew.ms = SEND_VERSION_TTL_MS
    await wiring.sendToSession(ID, 'two')
    a.skew.ms = 3 * SEND_VERSION_TTL_MS
    await wiring.sendToSession(ID, 'three')
    expect(a.probe.calls).toBe(1)
    a.probe.answer('2.1.354 (Claude Code)')
    wiring.dispose()
  })

  it('dispose cancels a refresh whose timer has not fired', async () => {
    const a = adapter()
    const wiring = createSendWiring(a.deps)
    await wiring.sendToSession(ID, 'one')
    a.probe.answer('2.1.354 (Claude Code)')
    await turns()
    a.skew.ms = SEND_VERSION_TTL_MS
    const pending = wiring.sendToSession(ID, 'two') // schedules the refresh
    wiring.dispose()
    await pending
    await turns()
    await turns()
    expect(a.probe.calls).toBe(1)
  })
})
