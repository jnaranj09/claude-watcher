// The `CH.watchSnapshot` payload main builds on every load of the window's page (spec 2026-11-25
// §1 "Renderer reload or crash recovery"): the board the renderer would hold had it never
// reloaded, plus the live session terminals so it can register them again.
//
// PURE over its inputs (no Electron), so the `main-unit` project tests it. The board half goes
// through the SAME gate and enricher as the live deltas (`shouldShipToBoard`, `enrichDelta`): a
// session the board never shows stays out, and a half-formed one is dropped by path + code (never
// the value) while the rest ship (never-crash: one bad session must not take down the board).
import { WatchSnapshotSchema } from '../../shared/schemas/watchSnapshot'
import type { WatchSnapshotPayload } from '../../shared/ipc/contract'
import type { Session } from '../../shared/schemas/session'
import type { AttentionTracker } from '../c9watch/attention'
import { enrichDelta } from '../c9watch/enrichDelta'
import { shouldShipToBoard } from '../c9watch/shipGate'

/** What main remembers about a terminal it spawned for a session: the card's label and workspace. */
export interface SnapshotTerminal {
  label: string
  workspaceId: string
}

export interface WatchSnapshotInput {
  sessions: Iterable<Session>
  tracker: Pick<AttentionTracker, 'columnOf' | 'enteredColumnAt'>
  isLaunched: (sessionId: string) => boolean
  /** The terminals main spawned with a launch recipe, keyed by terminalId. */
  terminals: ReadonlyMap<string, SnapshotTerminal>
  /** The terminal's pty is alive right now: a dead one is not registered again. */
  isLive: (terminalId: string) => boolean
  sessionIdFor: (terminalId: string) => string | null
}

type Card = WatchSnapshotPayload['sessions'][number]

/** The board half: every launched session, enriched like a live delta, without its `type` tag. A
 *  half-formed one is dropped (the enricher logged it by path + code). */
function boardCards(input: WatchSnapshotInput, byId: ReadonlyMap<string, Session>): Card[] {
  const cards: Card[] = []
  for (const session of byId.values()) {
    if (!shouldShipToBoard(session, input.isLaunched)) continue
    const enriched = enrichDelta(
      {
        epoch: 0,
        event: {
          type: 'session.updated',
          id: session.id,
          sessionName: session.sessionName,
          projectPath: session.projectPath,
          status: session.status
        }
      },
      input.tracker,
      byId
    )
    if (enriched === null || enriched.event.type !== 'session.updated') continue
    const card: Card & { type?: string } = { ...enriched.event }
    delete card.type
    cards.push(card)
  }
  return cards
}

/** The terminal half: the live terminals main spawned. */
function liveTerminals(input: WatchSnapshotInput): WatchSnapshotPayload['terminals'] {
  const terminals: WatchSnapshotPayload['terminals'] = []
  for (const [terminalId, meta] of input.terminals) {
    if (!input.isLive(terminalId)) continue
    terminals.push({
      terminalId,
      sessionId: input.sessionIdFor(terminalId),
      label: meta.label,
      workspaceId: meta.workspaceId
    })
  }
  return terminals
}

/** The validated snapshot, or null when the whole payload fails its schema (logged, path + code). */
export function buildWatchSnapshot(input: WatchSnapshotInput): WatchSnapshotPayload | null {
  const byId = new Map<string, Session>()
  for (const session of input.sessions) byId.set(session.id, session)
  const sessions = boardCards(input, byId)
  const terminals = liveTerminals(input)
  const parsed = WatchSnapshotSchema.safeParse({ sessions, terminals })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    console.error(
      `[claude-watcher][hub] dropped watch:snapshot path=${issue?.path.join('.') ?? ''} code=${issue?.code ?? ''}`
    )
    return null
  }
  // The checked input is returned, not `parsed.data`: Zod's optional fields read `T | undefined`,
  // which the payload type (exactOptionalPropertyTypes) refuses.
  return { sessions, terminals }
}
