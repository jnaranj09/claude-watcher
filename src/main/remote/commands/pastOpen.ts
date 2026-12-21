// Remote command `past.open` (spec 2026-12-01 phone past sessions): the phone resumes a Past
// session on the desktop. It sends the record id only. The gates, the desktop's Open decision and
// the refusal codes are the one answer the local API's `POST /v1/past-sessions/{id}/open` gives
// too (`openPastSessionForCaller`, `api/pastSessions.ts`); the phone's wire keeps its own output,
// the terminal id. An Open never changes the desktop's view.
import { EmptySchema, TerminalIdBodySchema } from '../../../shared/schemas/api'
import { PastOpenBodySchema } from '../../../shared/schemas/pastSession'
import { openPastSessionForCaller } from '../../api/pastSessions'
import { defineCommand } from '../../api/registry'

export const pastOpenCommand = defineCommand({
  id: 'past.open',
  mirrors: ['pastSessionOpen'],
  method: 'POST',
  path: '/remote/past/open',
  summary: 'Resume a past session on the desktop',
  params: EmptySchema,
  query: EmptySchema,
  body: PastOpenBodySchema,
  output: TerminalIdBodySchema,
  successStatus: 201,
  errorStatuses: [400, 404, 409, 503],
  async handler(ctx, { body }) {
    const out = openPastSessionForCaller(ctx, body.id)
    if (!out.ok) return out
    return { ok: true, status: 201, body: { terminalId: out.body.terminalId } }
  }
})
