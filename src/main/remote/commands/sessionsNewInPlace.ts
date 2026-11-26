// Remote command `sessions.newInPlace`: the dead pane's `New session` (case (b) of
// `terminalOpenCases.ts`): mint afresh and spawn the terminal's recipe in the SAME terminal id, so
// the phone keeps its handle. Not mirrored by an IPC channel of its own: on the desktop the pane's
// open does it.
import { EmptySchema, TerminalIdBodySchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const sessionsNewInPlaceCommand = defineCommand({
  id: 'sessions.newInPlace',
  method: 'POST',
  path: '/remote/sessions/new-in-place',
  summary: "Start a fresh session in a dead session terminal's place",
  params: EmptySchema,
  query: EmptySchema,
  body: TerminalIdBodySchema,
  output: TerminalIdBodySchema,
  successStatus: 200,
  errorStatuses: [400, 404, 409, 500],
  async handler(ctx, { body }) {
    const outcome = ctx.hub.respawnDead(body.terminalId)
    if (outcome === 'unknown_terminal') return { ok: false, status: 404, code: 'unknown_terminal' }
    if (outcome === 'not_dead') return { ok: false, status: 409, code: 'not_dead' }
    // The pty did not start: the manager already told the window; nothing the phone can fix.
    if (outcome === 'spawn_failed') return { ok: false, status: 500, code: 'internal' }
    return { ok: true, status: 200, body: { terminalId: body.terminalId } }
  }
})
