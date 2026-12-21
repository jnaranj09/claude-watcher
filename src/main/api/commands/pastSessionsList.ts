// Programmatic API — `GET /v1/past-sessions`. The archived cards the desktop's Past sessions
// dialog lists, so a script can find one to reopen (`POST /v1/past-sessions/{id}/open`). The
// selection is the phone's (`selectPastSessions`); the fields are PICKED into the HTTP wire's own
// words, never spread: a field added to the record must be a decision to publish.
import {
  ApiPastSessionListSchema,
  EmptySchema,
  SessionsListQuerySchema,
  type ApiPastSession
} from '../../../shared/schemas/api'
import { selectPastSessions } from '../pastSessions'
import { defineCommand, type ApiResult } from '../registry'

export const pastSessionsListCommand = defineCommand({
  id: 'past.list',
  method: 'GET',
  path: '/v1/past-sessions',
  summary: 'List the archived cards (Past sessions), newest end first',
  description:
    'Every workspace unless `workspaceId` narrows it (an unknown workspace is 404 ' +
    '`workspace_not_found`, a known one with none is `[]`). A card still on the board is not ' +
    'listed. Reopen one with `POST /v1/past-sessions/{id}/open`. State only: no prompts, no ' +
    'messages, no transcript path.',
  params: EmptySchema,
  query: SessionsListQuerySchema,
  body: null,
  output: ApiPastSessionListSchema,
  successStatus: 200,
  errorStatuses: [400, 401, 404],
  // No `no_window` gate: the Past sessions store lives in main.
  async handler(ctx, { query }): Promise<ApiResult<ApiPastSession[]>> {
    const selected = selectPastSessions(ctx, query.workspaceId)
    if (!selected.ok) return selected
    const body = selected.body.map((r) => ({
      id: r.id,
      sessionName: r.name,
      projectPath: r.cwd,
      workspaceId: r.workspaceId,
      tagIds: r.tagIds,
      launchedAt: r.launchedAt,
      endedAt: r.endedAt
    }))
    return { ok: true, status: 200, body }
  }
})
