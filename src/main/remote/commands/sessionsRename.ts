// Remote command `sessions.rename`: the desktop's rename (`CH.sessionRename`). Unlike the IPC
// handler (which treats an unknown id as a quiet no-op) the phone is told: `session_not_found`.
import { EmptySchema } from '../../../shared/schemas/api'
import { SessionRenameSchema } from '../../../shared/schemas/launch'
import { defineCommand } from '../../api/registry'

export const sessionsRenameCommand = defineCommand({
  id: 'sessions.rename',
  mirrors: ['sessionRename'],
  method: 'POST',
  path: '/remote/sessions/rename',
  summary: 'Rename a session',
  params: EmptySchema,
  query: EmptySchema,
  body: SessionRenameSchema,
  output: EmptySchema,
  successStatus: 200,
  errorStatuses: [400, 404],
  async handler(ctx, { body }) {
    if (!ctx.hub.hasSession(body.id)) return { ok: false, status: 404, code: 'session_not_found' }
    ctx.sessionService.rename(body.id, body.name)
    return { ok: true, status: 200, body: {} }
  }
})
