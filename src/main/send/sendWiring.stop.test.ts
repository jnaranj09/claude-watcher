// `stopFromPhone` on main's send adapter: the Esc goes to the asked terminal down the operator's
// input path labelled `phone`, and with no terminal manager nothing is stopped.
import { describe, expect, it } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import { createSendWiring, type SendWiring, type SendWiringDeps } from './sendWiring'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

function wiringWith(terminals: SendWiringDeps['terminals']): SendWiring {
  return createSendWiring({
    hub: () => ({
      terminalIdFor: () => null,
      sessionIdForTerminal: (id) => (id === 'term-2' ? 'session-2' : null),
      getSession: () => ({ status: 'Working' }) as Session,
      questionOpenFor: () => false
    }),
    terminals,
    operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
    version: { last: () => '2.1.356 (Claude Code)', read: () => null },
    timers: fastClock(),
    log: () => undefined
  })
}

describe('stopFromPhone', () => {
  it('writes one Esc to that terminal as phone input', async () => {
    const inputs: unknown[][] = []
    const fake = createFakeClaude()
    const wiring = wiringWith(() => ({
      readScreen: (_id, cb) => cb(fake.screen()),
      writeSend: () => false,
      input: (...args) => {
        inputs.push(args)
        return true
      }
    }))
    expect(await wiring.stopFromPhone('term-2')).toEqual({ ok: true })
    expect(inputs).toEqual([['term-2', '\x1b', 'phone']])
  })

  it('with no terminal manager it is session_not_live', async () => {
    expect(await wiringWith(() => null).stopFromPhone('term-2')).toEqual({
      ok: false,
      code: 'session_not_live'
    })
  })
})
