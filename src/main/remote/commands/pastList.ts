// Remote command `past.list` (spec 2026-12-01 phone past sessions): the Past sessions of the
// workspace the phone shows, newest end first. The selection is the one the local API's
// `GET /v1/past-sessions` uses (`selectPastSessions`, `api/pastSessions.ts`: the store's `list()`,
// which already hides live records and records whose workspace is gone). Each record is cut down to the wire record (`id`, `name`, `cwd`,
// `endedAt`, `tagIds`, `launchedAt`; the last two for the phone's tags and filters): never the
// workspace, transcript path or memory. NEVER-LOG-THE-VALUE: name and folder are
// operator content.
import { EmptySchema } from '../../../shared/schemas/api'
import {
  PastListBodySchema,
  PastListOutputSchema,
  type PastListOutput
} from '../../../shared/schemas/pastSession'
import { selectPastSessions } from '../../api/pastSessions'
import { defineCommand, type ApiResult } from '../../api/registry'

export const pastListCommand = defineCommand({
  id: 'past.list',
  mirrors: ['pastSessionsList'],
  method: 'POST',
  path: '/remote/past/list',
  summary: "List a workspace's past sessions, newest end first",
  params: EmptySchema,
  query: EmptySchema,
  body: PastListBodySchema,
  output: PastListOutputSchema,
  successStatus: 200,
  errorStatuses: [400, 404],
  async handler(ctx, { body }): Promise<ApiResult<PastListOutput>> {
    const selected = selectPastSessions(ctx, body.workspaceId)
    if (!selected.ok) return selected
    const sessions = selected.body.map((r) => ({
      id: r.id,
      name: r.name,
      cwd: r.cwd,
      endedAt: r.endedAt,
      tagIds: r.tagIds,
      launchedAt: r.launchedAt
    }))
    return { ok: true, status: 200, body: { sessions } }
  }
})
