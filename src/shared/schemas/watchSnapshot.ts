// Validate-at-source for the `watch:snapshot` push (main -> renderer, spec 2026-11-25 §1 "Renderer
// reload or crash recovery"). On every load of the window's page main sends the whole board and
// the live terminals, so a reloaded renderer rebuilds what it lost while the ptys lived on.
//
// `sessions` are the ENRICHED `session.updated` members without their `type` tag (the same fields
// the live deltas carry, `EnrichedSessionUpdatedSchema`); `terminals` are the live session
// terminals main spawned. `label` and the session name are operator content: on a parse miss the
// caller logs PATH + CODE only, never the value (zod-boundaries.md).
import { z } from 'zod'
import { EnrichedSessionUpdatedSchema } from './watchDelta'

/** One board card as the snapshot carries it: a `session.updated` member minus its `type`. */
export const WatchSnapshotSessionSchema = EnrichedSessionUpdatedSchema.omit({ type: true })

/** One live session terminal: its id, the session it is bound to (null before the binding), the
 *  card label and the workspace the card was stamped with. */
export const WatchSnapshotTerminalSchema = z.object({
  terminalId: z.string().min(1),
  sessionId: z.string().min(1).nullable(),
  label: z.string().min(1),
  workspaceId: z.string().min(1)
})

export const WatchSnapshotSchema = z.object({
  sessions: z.array(WatchSnapshotSessionSchema),
  terminals: z.array(WatchSnapshotTerminalSchema)
})
