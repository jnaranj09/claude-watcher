// The guarded send core's re-checks and its settling (F18 final review F6, F7, F8, F11): the card
// is read again inside each screen read, so a card that stops being scripted or an operator key
// that lands between the checks and the read stops the send; a send that ends `send_not_confirmed`
// frees its terminal; and a timer or log dep that throws while a send settles never strands it.
import { describe, expect, it } from 'vitest'
import { createGuardedSend, type GuardedSendDeps, type SendResult } from './guardedSend'
import { fastClock } from './test/coreRig'
import { createFakeClaude, type FakeClaude } from './test/fakeClaude'

const PTY_A = 'term-a'
const PTY_B = 'term-b'
const LINE = 'claim 4'
const PASTE = `\x1b[200~${LINE}\x1b[201~`

interface Harness {
  deps: GuardedSendDeps
  card: { scripted: boolean; status: string; questionOpen: boolean }
  /** Each terminal's fake claude, made on first use. */
  claude: (terminalId: string) => FakeClaude
  writes: string[]
  logs: string[]
}

/** One card per terminal over its own cooperative fake claude; `beforeRead(n)` runs before the
 *  n-th screen read (1-based, counted over every terminal) is taken. */
function harness(beforeRead: (n: number, h: Harness) => void = () => {}): Harness {
  const clock = fastClock()
  const fakes = new Map<string, FakeClaude>()
  let reads = 0
  const h: Harness = {
    card: { scripted: true, status: 'YourTurn', questionOpen: false },
    writes: [],
    logs: [],
    claude: (terminalId) => {
      const known = fakes.get(terminalId)
      if (known !== undefined) return known
      const made = createFakeClaude({ now: clock.now })
      fakes.set(terminalId, made)
      return made
    },
    deps: {
      ...clock,
      claudeVersion: () => ({ major: 2, minor: 1 }),
      card: () => ({ ...h.card }),
      lastOperatorWriteAt: (terminalId) => h.claude(terminalId).lastOperatorWriteAt(),
      operatorWritesSince: (terminalId, t) => h.claude(terminalId).operatorWritesSince(t),
      readScreen: (terminalId, cb) => {
        reads += 1
        beforeRead(reads, h)
        const claude = h.claude(terminalId)
        while (claude.step());
        claude.draw()
        cb(claude.screen())
      },
      write: (terminalId, data) => {
        h.writes.push(data)
        h.claude(terminalId).write(data)
        return true
      },
      log: (line) => h.logs.push(line)
    }
  }
  return h
}

/** The send's answer, or `stranded` when it has not settled after a few real timer turns. */
function answerOf(pending: Promise<SendResult>): Promise<SendResult | 'stranded'> {
  return Promise.race([
    pending,
    new Promise<'stranded'>((resolve) => setTimeout(() => resolve('stranded'), 200))
  ])
}

describe('guarded send: the card is checked again inside each read', () => {
  it('scripted turned off between the checks and the first read → session_not_scripted, no write', async () => {
    const h = harness((n, self) => {
      if (n === 1) self.card.scripted = false
    })
    const core = createGuardedSend(h.deps)
    expect(await core.send(PTY_A, LINE)).toEqual({ ok: false, code: 'session_not_scripted' })
    expect(h.writes).toEqual([])
    core.dispose()
  })

  it('scripted turned off between polls with our text in the box → no Enter, the box cleared', async () => {
    const h = harness((n, self) => {
      if (n === 2) self.card.scripted = false
    })
    const core = createGuardedSend(h.deps)
    expect(await core.send(PTY_A, LINE)).toEqual({ ok: false, code: 'send_not_confirmed' })
    expect(h.writes).toEqual([PASTE, '\x15'])
    core.dispose()
  })

  it('an operator key between the checks and the first read → input_recent, no write', async () => {
    const h = harness((n, self) => {
      if (n === 1) self.claude(PTY_A).operatorKey('x')
    })
    const core = createGuardedSend(h.deps)
    expect(await core.send(PTY_A, LINE)).toEqual({ ok: false, code: 'input_recent' })
    expect(h.writes).toEqual([])
    core.dispose()
  })
})

describe('guarded send: send_not_confirmed frees the terminal', () => {
  it('a slash list under our text → Ctrl+U, send_not_confirmed; the next send goes through', async () => {
    const h = harness()
    const core = createGuardedSend(h.deps)
    expect(await core.send(PTY_A, '/usage')).toEqual({ ok: false, code: 'send_not_confirmed' })
    expect(await core.send(PTY_A, LINE)).toEqual({ ok: true })
    expect(h.writes).toEqual(['\x1b[200~/usage\x1b[201~', '\x15', PASTE, '\r'])
    core.dispose()
  })
})

describe('guarded send: a throwing dep while a send settles', () => {
  it('a throwing log: the refusal still reaches the caller and the terminal is free', async () => {
    const h = harness()
    h.deps.log = () => {
      throw new Error('log sink down')
    }
    h.claude(PTY_A).write('\x1b[200~draft\x1b[201~')
    const core = createGuardedSend(h.deps)
    expect(await answerOf(core.send(PTY_A, LINE))).toEqual({
      ok: false,
      code: 'input_has_draft'
    })
    expect(await answerOf(core.send(PTY_A, LINE))).toEqual({
      ok: false,
      code: 'input_has_draft'
    })
    core.dispose()
  })

  it('a throwing clearTimeout at dispose: the send settles, dispose does not throw, nothing more is written', async () => {
    const h = harness()
    h.deps.clearTimeout = () => {
      throw new Error('timer gone')
    }
    const core = createGuardedSend(h.deps)
    const pending = core.send(PTY_A, LINE) // pasted; its first poll is pending
    expect(() => core.dispose()).not.toThrow()
    expect(await answerOf(pending)).toEqual({ ok: false, code: 'session_not_live' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(h.writes).toEqual([PASTE])
    expect(h.logs).toContain(`[claude-watcher][send] code=send_timer_clear_failed session=${PTY_A}`)
  })

  it('a throwing log at dispose: every send in flight still settles', async () => {
    const h = harness()
    const core = createGuardedSend(h.deps)
    const first = core.send(PTY_A, LINE)
    const second = core.send(PTY_B, LINE)
    h.deps.log = () => {
      throw new Error('log sink down')
    }
    core.dispose()
    expect(await answerOf(first)).toEqual({ ok: false, code: 'session_not_live' })
    expect(await answerOf(second)).toEqual({ ok: false, code: 'session_not_live' })
  })
})
