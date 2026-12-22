// The guarded send core (spec 2026-12-21 "The guarded send core", "Order of one send" 1–8, machine
// M1). Each row of M1's table, driven against the fake claude (`test/fakeClaude.ts`) on Vitest's
// fake timers. The invariants (I1, I2) live in `sendGuard.invariant.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGuardedSend, type GuardedSendDeps, type SendResult } from './guardedSend'
import { SEND_CONFIRM_MS, SEND_CONFIRM_POLL_MS } from './constants'
import type { ScreenRead } from './screenRead'
import { createFakeClaude, type FakeClaude } from './test/fakeClaude'

const TERMINAL = 'term-1'
const TEXT = 'claim 3'
const PASTE = `\x1b[200~${TEXT}\x1b[201~`

interface Card {
  scripted: boolean
  status: string
  questionOpen: boolean
}

interface Rig {
  fake: FakeClaude
  card: Card
  /** The terminal is gone: `card()` answers null. */
  cardGone: boolean
  writes: string[]
  logs: string[]
  /** Called on every read (1-based count) before the screen is taken; return a screen (or null)
   *  to answer with it instead of the fake's. */
  onRead: ((n: number) => ScreenRead | null | undefined) | null
  /** Cooperative: claude reads every queued byte and draws before each read. Lazy: it never does. */
  cooperative: boolean
  version: { major: number; minor: number } | null
  writeOk: (data: string) => boolean
  deps: GuardedSendDeps
}

function makeRig(): Rig {
  const fake = createFakeClaude({ now: () => Date.now() })
  let reads = 0
  const rig: Rig = {
    fake,
    card: { scripted: true, status: 'WaitingForInput', questionOpen: false },
    cardGone: false,
    writes: [],
    logs: [],
    onRead: null,
    cooperative: true,
    version: { major: 2, minor: 1 },
    writeOk: () => true,
    deps: {
      card: (id) => (id === TERMINAL && !rig.cardGone ? { ...rig.card } : null),
      claudeVersion: () => rig.version,
      readScreen: (_id, cb) => {
        reads += 1
        const custom = rig.onRead?.(reads)
        if (custom !== undefined) return cb(custom)
        if (rig.cooperative) {
          while (fake.step());
          fake.draw()
        }
        cb(fake.screen())
      },
      lastOperatorWriteAt: () => fake.lastOperatorWriteAt(),
      operatorWritesSince: (_id, t) => fake.operatorWritesSince(t),
      write: (_id, data) => {
        if (!rig.writeOk(data)) return false
        rig.writes.push(data)
        fake.write(data)
        return true
      },
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      log: (line) => rig.logs.push(line)
    }
  }
  return rig
}

/** A screen with no input box at all (a redraw in progress). */
function blankScreen(): ScreenRead {
  const row = Array.from({ length: 80 }, () => ({ ch: ' ', dim: false }))
  return {
    rows: Array.from({ length: 24 }, () => row.map((c) => ({ ...c }))),
    cursorRow: 0,
    cursorCol: 0,
    cursorHidden: false,
    cols: 80
  }
}

/** Run the send to its end on fake time. */
async function settle(promise: Promise<SendResult>): Promise<SendResult> {
  let result: SendResult | null = null
  void promise.then((r) => (result = r))
  for (let i = 0; result === null && i < 100; i++) {
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_POLL_MS)
  }
  if (result === null) throw new Error('the send never settled')
  return result
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(100_000)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('guarded send: the happy path', () => {
  it('pastes, sees exactly its text, then presses Enter', async () => {
    const rig = makeRig()
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: true })
    expect(rig.writes).toEqual([PASTE, '\r'])
    while (rig.fake.step());
    expect(rig.fake.enterLandedOn).toEqual(['ours-only'])
    core.dispose()
  })

  it('a wrapped long text still matches (rows joined, whitespace dropped)', async () => {
    const rig = makeRig()
    const core = createGuardedSend(rig.deps)
    const long = 'word '.repeat(40).trim()
    expect(await settle(core.send(TERMINAL, long))).toEqual({ ok: true })
    expect(rig.writes).toEqual([`\x1b[200~${long}\x1b[201~`, '\r'])
    core.dispose()
  })
})

describe('guarded send: Checking (no write)', () => {
  it.each([
    [
      'no card',
      (r: Rig): void => {
        r.cardGone = true
      },
      'session_not_live'
    ],
    [
      'not scripted',
      (r: Rig): void => {
        r.card.scripted = false
      },
      'session_not_scripted'
    ],
    [
      'claude 2.2',
      (r: Rig): void => {
        r.version = { major: 2, minor: 2 }
      },
      'claude_untested'
    ],
    [
      'claude 3.1',
      (r: Rig): void => {
        r.version = { major: 3, minor: 1 }
      },
      'claude_untested'
    ],
    [
      'an unreadable claude version',
      (r: Rig): void => {
        r.version = null
      },
      'claude_untested'
    ],
    ...['NeedsPermission', 'NeedsAttention', 'Connecting', 'Odd'].map(
      (status) =>
        [
          `status ${status}`,
          (r: Rig): void => {
            r.card.status = status
          },
          'input_not_ready'
        ] as const
    ),
    [
      'a question open',
      (r: Rig): void => {
        r.card.questionOpen = true
      },
      'input_not_ready'
    ]
  ] as const)('%s → %s', async (_label, arrange, code) => {
    const rig = makeRig()
    arrange(rig)
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it.each(['WaitingForInput', 'YourTurn', 'Working'])('status %s may send', async (status) => {
    const rig = makeRig()
    rig.card.status = status
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: true })
    core.dispose()
  })

  it('an operator write 400 ms ago → input_recent', async () => {
    const rig = makeRig()
    rig.fake.operatorKey('x')
    while (rig.fake.step());
    rig.fake.write('\x15') // claude cleared it again: only the recorder remembers the key
    while (rig.fake.step());
    rig.fake.draw()
    vi.advanceTimersByTime(400)
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'input_recent' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it('an operator write 500 ms ago is quiet enough', async () => {
    const rig = makeRig()
    rig.fake.operatorKey('x')
    rig.fake.write('\x15')
    while (rig.fake.step());
    rig.fake.draw()
    vi.advanceTimersByTime(500)
    rig.writes.length = 0
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: true })
    core.dispose()
  })

  it('a second send while the first polls → send_in_progress, and the first goes on', async () => {
    const rig = makeRig()
    rig.cooperative = false
    const core = createGuardedSend(rig.deps)
    const first = core.send(TERMINAL, TEXT)
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_POLL_MS * 2)
    expect(await core.send(TERMINAL, TEXT)).toEqual({ ok: false, code: 'send_in_progress' })
    expect(rig.writes).toEqual([PASTE])
    rig.cooperative = true
    expect(await settle(first)).toEqual({ ok: true })
    expect(rig.writes).toEqual([PASTE, '\r'])
    core.dispose()
  })

  it('another terminal is not busy while one polls', async () => {
    const rig = makeRig()
    rig.cooperative = false
    const core = createGuardedSend(rig.deps)
    void core.send(TERMINAL, TEXT)
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_POLL_MS)
    expect(await core.send('term-2', TEXT)).toEqual({ ok: false, code: 'session_not_live' })
    core.dispose()
  })
})

describe('guarded send: phase 1 (the read before the paste)', () => {
  it('a draft in the box → input_has_draft', async () => {
    const rig = makeRig()
    rig.fake.write('\x1b[200~half typed\x1b[201~')
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'input_has_draft' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it('a dialog over a draft → input_not_ready', async () => {
    const rig = makeRig()
    rig.fake.write('\x1b[200~half\x1b[201~')
    rig.fake.openDialog()
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'input_not_ready' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it('a dialog with no box (absent) → input_not_ready', async () => {
    const rig = makeRig()
    rig.fake.openDialog()
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'input_not_ready' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it('the mirror is gone (null) → session_not_live', async () => {
    const rig = makeRig()
    rig.onRead = () => null
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'session_not_live' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it('the paste write fails → session_not_live', async () => {
    const rig = makeRig()
    rig.writeOk = () => false
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'session_not_live' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })

  it('the card turned between the checks and the read → input_not_ready, no write', async () => {
    const rig = makeRig()
    rig.onRead = () => {
      rig.card.status = 'NeedsPermission'
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'input_not_ready' })
    expect(rig.writes).toEqual([])
    core.dispose()
  })
})

describe('guarded send: phase 2 (the confirm poll)', () => {
  it('absent twice (a redraw), then our text → ok', async () => {
    const rig = makeRig()
    rig.onRead = (n) => (n === 2 || n === 3 ? blankScreen() : undefined)
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: true })
    expect(rig.writes).toEqual([PASTE, '\r'])
    core.dispose()
  })

  it('an operator key after the paste → send_left_in_box, no Ctrl+U', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.fake.operatorKey('x')
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })

  it('an operator key even while the box still shows exactly our text → send_left_in_box', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n !== 2) return undefined
      while (rig.fake.step());
      rig.fake.draw()
      rig.fake.operatorKey('x') // written, not yet read by claude
      return rig.fake.screen()
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })

  it('a slash list drawn under our text → Ctrl+U, send_not_confirmed', async () => {
    const rig = makeRig()
    const core = createGuardedSend(rig.deps)
    const result = await settle(core.send(TERMINAL, '/usage'))
    expect(result).toEqual({ ok: false, code: 'send_not_confirmed' })
    expect(rig.writes).toEqual(['\x1b[200~/usage\x1b[201~', '\x15'])
    core.dispose()
  })

  it('1500 ms of an empty box → send_left_in_box (the paste may still land), nothing more written', async () => {
    const rig = makeRig()
    rig.cooperative = false
    const core = createGuardedSend(rig.deps)
    let result: SendResult | null = null
    void core.send(TERMINAL, TEXT).then((r) => (result = r))
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_MS - SEND_CONFIRM_POLL_MS)
    expect(result).toBeNull()
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_POLL_MS)
    expect(result).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(rig.writes).toEqual([PASTE])
    expect(vi.getTimerCount()).toBe(0)
    core.dispose()
  })

  it('1500 ms with the box never found (absent) → send_left_in_box', async () => {
    const rig = makeRig()
    rig.onRead = (n) => (n >= 2 ? blankScreen() : undefined)
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })

  it('status turns NeedsAttention mid-poll with ours in the box → Ctrl+U, send_not_confirmed', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.card.status = 'NeedsAttention'
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({
      ok: false,
      code: 'send_not_confirmed'
    })
    expect(rig.writes).toEqual([PASTE, '\x15'])
    core.dispose()
  })

  it('a question opens mid-poll with ours in the box → Ctrl+U, send_not_confirmed', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.card.questionOpen = true
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({
      ok: false,
      code: 'send_not_confirmed'
    })
    expect(rig.writes).toEqual([PASTE, '\x15'])
    core.dispose()
  })

  it('a dialog drawn over our text → send_left_in_box at that read (the box text is not readable)', async () => {
    const rig = makeRig()
    let reads = 0
    rig.onRead = (n) => {
      reads = n
      if (n === 2) rig.fake.openDialog()
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'send_left_in_box' })
    expect(rig.writes).toEqual([PASTE])
    expect(reads).toBe(2)
    core.dispose()
  })

  it('a draft that differs from our text → send_left_in_box, no Ctrl+U', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.fake.write('\x1b[200~zz\x1b[201~') // a stray byte from no operator key
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'send_left_in_box' })
    core.dispose()
  })

  it('the card is gone mid-poll → session_not_live', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.cardGone = true
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'session_not_live' })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })

  it('the mirror is gone mid-poll → session_not_live', async () => {
    const rig = makeRig()
    rig.onRead = (n) => (n === 2 ? null : undefined)
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'session_not_live' })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })

  it('the Enter write fails → session_not_live', async () => {
    const rig = makeRig()
    rig.writeOk = (data) => data !== '\r'
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: false, code: 'session_not_live' })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })
})

describe('guarded send: dispose and the in-flight entry', () => {
  it('dispose mid-poll → session_not_live, no write after, no timer left', async () => {
    const rig = makeRig()
    rig.cooperative = false
    const core = createGuardedSend(rig.deps)
    const pending = core.send(TERMINAL, TEXT)
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_POLL_MS * 3)
    core.dispose()
    expect(await pending).toEqual({ ok: false, code: 'session_not_live' })
    expect(vi.getTimerCount()).toBe(0)
    rig.cooperative = true
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_MS)
    expect(rig.writes).toEqual([PASTE])
  })

  it('a read answered after dispose writes nothing', async () => {
    const rig = makeRig()
    let late: (() => void) | null = null
    const deps: GuardedSendDeps = {
      ...rig.deps,
      readScreen: (_id, cb) => {
        late = () => cb(rig.fake.screen())
      }
    }
    const core = createGuardedSend(deps)
    const pending = core.send(TERMINAL, TEXT)
    core.dispose()
    expect(await pending).toEqual({ ok: false, code: 'session_not_live' })
    ;(late as (() => void) | null)?.()
    expect(rig.writes).toEqual([])
  })

  it('a send after dispose → session_not_live, no write', async () => {
    const rig = makeRig()
    const core = createGuardedSend(rig.deps)
    core.dispose()
    expect(await core.send(TERMINAL, TEXT)).toEqual({ ok: false, code: 'session_not_live' })
    expect(rig.writes).toEqual([])
  })

  it.each([
    [
      'ok',
      (r: Rig): void => {
        r.cooperative = true
      }
    ],
    [
      'send_not_confirmed',
      (r: Rig): void => {
        r.cooperative = false
      }
    ],
    [
      'send_left_in_box',
      (r: Rig): void => {
        r.onRead = (n) => (n === 2 ? (r.fake.operatorKey('x'), undefined) : undefined)
      }
    ],
    ['input_has_draft', (r: Rig): void => r.fake.write('\x1b[200~x\x1b[201~')],
    [
      'session_not_live',
      (r: Rig): void => {
        r.onRead = () => null
      }
    ]
  ] as const)('after %s the terminal is free again', async (_label, arrange) => {
    const rig = makeRig()
    arrange(rig)
    const core = createGuardedSend(rig.deps)
    await settle(core.send(TERMINAL, TEXT))
    expect(vi.getTimerCount()).toBe(0)
    const next = await settle(core.send(TERMINAL, TEXT))
    expect(next).not.toEqual({ ok: false, code: 'send_in_progress' })
    core.dispose()
  })
})

describe('guarded send: logs', () => {
  it('logs the code and the terminal id, never the text', async () => {
    const rig = makeRig()
    rig.cooperative = false
    const core = createGuardedSend(rig.deps)
    const marker = 'MARKER-7f3a secret words'
    await settle(core.send(TERMINAL, marker))
    rig.card.scripted = false
    await settle(core.send(TERMINAL, marker))
    core.dispose()
    expect(rig.logs).toEqual([
      `[claude-watcher][send] code=send_left_in_box session=${TERMINAL}`,
      `[claude-watcher][send] code=session_not_scripted session=${TERMINAL}`
    ])
    expect(rig.logs.join('\n')).not.toContain('MARKER')
  })
})

describe('guarded send: a throwing dep settles the send (fix round 1)', () => {
  /** The send settled with `code`, the terminal is free again, and no timer is left. */
  async function expectSettledFree(rig: Rig, result: SendResult, code: string): Promise<void> {
    expect(result).toEqual({ ok: false, code })
    expect(vi.getTimerCount()).toBe(0)
    expect(rig.logs).toContain(
      `[claude-watcher][send] code=send_internal_error session=${TERMINAL}`
    )
  }

  it('a throwing card dep → session_not_live, no write, the terminal free', async () => {
    const rig = makeRig()
    const card = rig.deps.card
    let broken = true
    const core = createGuardedSend({
      ...rig.deps,
      card: (id) => {
        if (broken) throw new Error(`boom ${TEXT}`)
        return card(id)
      }
    })
    await expectSettledFree(rig, await settle(core.send(TERMINAL, TEXT)), 'session_not_live')
    expect(rig.writes).toEqual([])
    broken = false
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({ ok: true })
    expect(rig.logs.join('\n')).not.toContain(TEXT)
    core.dispose()
  })

  it('a synchronous throw from readScreen → session_not_live, no write, the terminal free', async () => {
    const rig = makeRig()
    let broken = true
    const core = createGuardedSend({
      ...rig.deps,
      readScreen: (id, cb) => {
        if (broken) throw new Error('mirror broke')
        rig.deps.readScreen(id, cb)
      }
    })
    await expectSettledFree(rig, await settle(core.send(TERMINAL, TEXT)), 'session_not_live')
    expect(rig.writes).toEqual([])
    broken = false
    expect(await settle(core.send(TERMINAL, TEXT))).not.toEqual({
      ok: false,
      code: 'send_in_progress'
    })
    core.dispose()
  })

  it('a throwing write on the paste → send_left_in_box (the bytes may be in), no more writes', async () => {
    const rig = makeRig()
    let broken = true
    const core = createGuardedSend({
      ...rig.deps,
      write: (id, data) => {
        if (broken) throw new Error('pty broke')
        return rig.deps.write(id, data)
      }
    })
    await expectSettledFree(rig, await settle(core.send(TERMINAL, TEXT)), 'send_left_in_box')
    expect(rig.writes).toEqual([])
    broken = false
    expect(await settle(core.send(TERMINAL, TEXT))).not.toEqual({
      ok: false,
      code: 'send_in_progress'
    })
    core.dispose()
  })

  it('a throw on the phase-2 poll after the paste → send_left_in_box, no Enter, the terminal free', async () => {
    const rig = makeRig()
    let reads = 0
    const core = createGuardedSend({
      ...rig.deps,
      readScreen: (id, cb) => {
        reads += 1
        if (reads === 2) throw new Error('mirror broke')
        rig.deps.readScreen(id, cb)
      }
    })
    await expectSettledFree(rig, await settle(core.send(TERMINAL, TEXT)), 'send_left_in_box')
    expect(rig.writes).toEqual([PASTE])
    expect(await settle(core.send(TERMINAL, TEXT))).not.toEqual({
      ok: false,
      code: 'send_in_progress'
    })
    core.dispose()
  })

  it('a throw inside the phase-2 read callback → send_left_in_box, no Enter', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.cardGone = true
      return undefined
    }
    const core = createGuardedSend({
      ...rig.deps,
      card: (id) => {
        if (rig.cardGone) throw new Error('board broke')
        return rig.deps.card(id)
      }
    })
    await expectSettledFree(rig, await settle(core.send(TERMINAL, TEXT)), 'send_left_in_box')
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })
})

describe('guarded send: more phase-2 and terminal cases (fix round 1)', () => {
  it('a different draft → send_left_in_box and the writes are exactly the paste', async () => {
    const rig = makeRig()
    rig.onRead = (n) => {
      if (n === 2) rig.fake.write('\x1b[200~zz\x1b[201~')
      return undefined
    }
    const core = createGuardedSend(rig.deps)
    expect(await settle(core.send(TERMINAL, TEXT))).toEqual({
      ok: false,
      code: 'send_left_in_box'
    })
    expect(rig.writes).toEqual([PASTE])
    core.dispose()
  })

  it('a second live card on another terminal is not send_in_progress while the first polls', async () => {
    const first = createFakeClaude({ now: () => Date.now() })
    const second = createFakeClaude({ now: () => Date.now() })
    const fakes = new Map([
      [TERMINAL, { fake: first, cooperative: false }],
      ['term-2', { fake: second, cooperative: true }]
    ])
    const writes: Array<[string, string]> = []
    const core = createGuardedSend({
      card: (id) =>
        fakes.has(id) ? { scripted: true, status: 'WaitingForInput', questionOpen: false } : null,
      claudeVersion: () => ({ major: 2, minor: 1 }),
      readScreen: (id, cb) => {
        const entry = fakes.get(id)
        if (entry === undefined) return cb(null)
        if (entry.cooperative) {
          while (entry.fake.step());
          entry.fake.draw()
        }
        cb(entry.fake.screen())
      },
      lastOperatorWriteAt: () => null,
      operatorWritesSince: () => 0,
      write: (id, data) => {
        writes.push([id, data])
        fakes.get(id)?.fake.write(data)
        return true
      },
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      log: () => undefined
    })
    const polling = core.send(TERMINAL, TEXT)
    await vi.advanceTimersByTimeAsync(SEND_CONFIRM_POLL_MS * 2)
    expect(await settle(core.send('term-2', TEXT))).toEqual({ ok: true })
    expect(writes).toEqual([
      [TERMINAL, PASTE],
      ['term-2', PASTE],
      ['term-2', '\r']
    ])
    core.dispose()
    expect(await polling).toEqual({ ok: false, code: 'session_not_live' })
  })
})
