// Remote command `sessions.seen`: the desktop's seen (`CH.sessionSeen`): a YourTurn card demotes.
import { EmptySchema } from '../../../shared/schemas/api'
import { SessionSeenSchema } from '../../../shared/schemas/launch'
import { defineCommand } from '../../api/registry'

export const sessionsSeenCommand = defineCommand({
  id: 'sessions.seen',
  mirrors: ['sessionSeen'],
  method: 'POST',
  path: '/remote/sessions/seen',
  summary: 'Mark a session seen',
  params: EmptySchema,
  query: EmptySchema,
  body: SessionSeenSchema,
  output: EmptySchema,
  successStatus: 200,
  errorStatuses: [400, 404],
  async handler(ctx, { body }) {
    if (!ctx.hub.hasSession(body.id)) return { ok: false, status: 404, code: 'session_not_found' }
    ctx.sessionService.seen(body.id)
    return { ok: true, status: 200, body: {} }
  }
})
