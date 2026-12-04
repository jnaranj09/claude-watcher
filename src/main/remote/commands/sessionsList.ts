// Remote command `sessions.list`: the phone's session list. The full board card plus `terminalId`
// (`RemoteSessionSchema`), including `pendingToolDetail`: the owner decided session content reaches
// the phone (2026-11-25). NOT the state-only `ApiSession` of the HTTP API.
import { z } from 'zod'
import { RemoteSessionSchema } from '../../../shared/remote/protocol'
import { EmptySchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const sessionsListCommand = defineCommand({
  id: 'sessions.list',
  method: 'GET',
  path: '/remote/sessions',
  summary: "The phone's session list",
  params: EmptySchema,
  query: EmptySchema,
  body: null,
  output: z.array(RemoteSessionSchema),
  successStatus: 200,
  errorStatuses: [400],
  async handler(ctx) {
    return { ok: true, status: 200, body: ctx.hub.remoteSessions() }
  }
})
