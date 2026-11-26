// Remote command `sessions.archive`: the desktop's Archive (`CH.sessionArchive`), through the same
// service function as its IPC handler (`sessions/sessionService.ts`).
import { EmptySchema } from '../../../shared/schemas/api'
import { SessionArchiveSchema } from '../../../shared/schemas/launch'
import { defineCommand } from '../../api/registry'

export const sessionsArchiveCommand = defineCommand({
  id: 'sessions.archive',
  mirrors: ['sessionArchive'],
  method: 'POST',
  path: '/remote/sessions/archive',
  summary: 'Stop the session pty and archive its card',
  params: EmptySchema,
  query: EmptySchema,
  body: SessionArchiveSchema,
  output: EmptySchema,
  successStatus: 200,
  errorStatuses: [400, 404],
  async handler(ctx, { body }) {
    if (!ctx.sessionService.knowsTerminal(body.terminalId)) {
      return { ok: false, status: 404, code: 'unknown_terminal' }
    }
    ctx.sessionService.archive(body.terminalId)
    return { ok: true, status: 200, body: {} }
  }
})
