// The guarded send core on a still screen, shared by the invariant tests of I1 and I5
// (spec 2026-12-21 "Invariants"). LOCKED helper (`docs/agent/invariants.lock`): a builder never
// edits this file; changing it is the owner's act, like changing the invariant tests that use it.
//
// The rig is the world in which a send WOULD be written to the pty: claude 2.1, an empty input box
// that never changes (a fresh fake claude, `fakeClaude.ts`), nobody typing. So only the card (its
// `scripted` flag and its status) stands between a call and a write. Its clock runs ahead on its
// own (`fastClock`), so a send that gets past the checks always ends (its poll runs out) and a test
// never hangs on a send that should not have started.
import fc from 'fast-check'
import { SendTextSchema } from '../../../shared/schemas/send'
import { createGuardedSend, type GuardedSendDeps, type SendResult } from '../guardedSend'
import { createFakeClaude } from './fakeClaude'

export const RIG_TERMINAL = 'term-1'
export const RIG_SESSION = 'aaaaaaaa-0000-4000-8000-000000000001'

/** The statuses a send may go through (spec "Guarded send core", step 4), plus ones it may not. */
export const RIG_STATUSES = [
  'WaitingForInput',
  'YourTurn',
  'Working',
  'NeedsPermission',
  'NeedsAttention',
  'Connecting',
  'Odd'
]

/** Texts the text rule accepts: plain, grapheme and fixed cases (`SendTextSchema` decides). */
export const validSendTextArb = fc
  .oneof(
    fc.string({ minLength: 1, maxLength: 60 }),
    fc.string({ minLength: 1, maxLength: 60, unit: 'grapheme' }),
    fc.constantFrom('claim 3', '/pm claim 3', 'hola, ¿qué tal?', '😀'.repeat(500))
  )
  .filter((s) => SendTextSchema.safeParse(s).success)

/** Every read moves the clock 100 ms; a timer fires on the next macrotask turn. */
export function fastClock(): Pick<GuardedSendDeps, 'now' | 'setTimeout' | 'clearTimeout'> {
  let t = 10_000
  let nextId = 0
  const live = new Map<number, NodeJS.Immediate>()
  return {
    now: () => (t += 100),
    setTimeout: (fn) => {
      const id = ++nextId
      live.set(
        id,
        setImmediate(() => {
          live.delete(id)
          fn()
        })
      )
      return id
    },
    clearTimeout: (handle) => {
      const immediate = live.get(Number(handle))
      if (immediate !== undefined) clearImmediate(immediate)
      live.delete(Number(handle))
    }
  }
}

export interface StillCardOptions {
  /** R1: a card with `scripted` absent reports `false` here (the caller maps `=== true`). */
  scripted: boolean
  status: string
  /** Every write the core makes to the pty, in order. */
  writes?: string[]
  /** Every line the core logs. */
  log?: string[]
}

/** The core's deps for one card on `RIG_TERMINAL` over a still, empty input box. */
export function stillCardDeps(opts: StillCardOptions): GuardedSendDeps {
  const fake = createFakeClaude()
  return {
    ...fastClock(),
    card: (id) =>
      id === RIG_TERMINAL
        ? { scripted: opts.scripted, status: opts.status, questionOpen: false }
        : null,
    claudeVersion: () => ({ major: 2, minor: 1 }),
    readScreen: (_id, cb) => cb(fake.screen()),
    lastOperatorWriteAt: () => null,
    operatorWritesSince: () => 0,
    write: (_id, data) => {
      opts.writes?.push(data)
      return true
    },
    log: (line) => opts.log?.push(line)
  }
}

export type SendToSession = (
  sessionId: string,
  text: string
) => Promise<SendResult | { ok: false; code: 'session_not_found' }>

/** ONE real core over the still card, behind main's adapter from session id to terminal id
 *  (`RIG_SESSION` → `RIG_TERMINAL`; any other id is `session_not_found`), the shape both doors get
 *  as `sendToSession`. */
export function stillCardSendToSession(opts: StillCardOptions): {
  sendToSession: SendToSession
  dispose: () => void
} {
  const core = createGuardedSend(stillCardDeps(opts))
  return {
    sendToSession: (sessionId, text) =>
      sessionId === RIG_SESSION
        ? core.send(RIG_TERMINAL, text)
        : Promise.resolve({ ok: false, code: 'session_not_found' }),
    dispose: () => core.dispose()
  }
}
