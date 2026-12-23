// When the operator last typed into each terminal, desktop or phone (spec 2026-12-21 scripted
// sessions). The terminal manager's `onInput` observer feeds it (lone focus reports left out). The
// guarded send reads it so a message is never joined with a key in flight; the phone's Stop
// (`send/stopTurn.ts`) reads it so a second Esc cannot clear the operator's draft. A send's own
// writes go through `terminalManager.writeSend`, which the observer does not see.
//
// Memory only, and only times: the typed bytes never reach this module.

/** The newest write times kept per terminal. A count past it reads as this many; the send only asks
 *  about the last few seconds, and whether that count is zero. */
const KEPT_WRITES = 256

export interface OperatorInput {
  /** The operator wrote to this terminal now. */
  note(terminalId: string): void
  /** The time of the operator's last write, or null if none. */
  lastWriteAt(terminalId: string): number | null
  /** How many writes were noted at time `>= t`: one in the same millisecond counts. */
  writesSince(terminalId: string, t: number): number
  /** The terminal ended: forget it. */
  drop(terminalId: string): void
}

export function createOperatorInput(now: () => number): OperatorInput {
  const writes = new Map<string, number[]>()
  return {
    note: (terminalId) => {
      const times = writes.get(terminalId) ?? []
      times.push(now())
      if (times.length > KEPT_WRITES) times.shift()
      writes.set(terminalId, times)
    },
    lastWriteAt: (terminalId) => writes.get(terminalId)?.at(-1) ?? null,
    writesSince: (terminalId, t) => (writes.get(terminalId) ?? []).filter((at) => at >= t).length,
    drop: (terminalId) => void writes.delete(terminalId)
  }
}
