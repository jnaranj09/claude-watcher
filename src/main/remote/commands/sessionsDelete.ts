// Remote command `sessions.delete`: the desktop's Delete (`CH.sessionDelete`): stop the pty, drop
// the card and any history record. The `sessionId` is only a hint (a dead pane has none).
import { EmptySchema } from '../../../shared/schemas/api'
import { SessionDeleteSchema } from '../../../shared/schemas/launch'
import { defineCommand } from '../../api/registry'

export const sessionsDeleteCommand = defineCommand({
  id: 'sessions.delete',
  mirrors: ['sessionDelete'],
  method: 'POST',
  path: '/remote/sessions/delete',
  summary: 'Stop the session pty and delete its card and history record',
  params: EmptySchema,
  query: EmptySchema,
  body: SessionDeleteSchema,
  output: EmptySchema,
  successStatus: 200,
  errorStatuses: [400, 404],
  async handler(ctx, { body }) {
    if (!ctx.sessionService.knowsTerminal(body.terminalId)) {
      return { ok: false, status: 404, code: 'unknown_terminal' }
    }
    ctx.sessionService.delete(body.terminalId, body.sessionId)
    return { ok: true, status: 200, body: {} }
  }
})
