// Programmatic API — `POST /v1/past-sessions/{id}/open`. Reopens (resumes) an archived card, like
// the desktop's Open and the phone's `past.open`, through the same answer
// (`openPastSessionForCaller`). The record id is the only input: main resolves folder, name,
// workspace and tags from its own record, and a reopen runs no initial prompt. It never takes the
// desktop's view: the card lands in its record's workspace, hidden, like an API create.
import {
  EmptySchema,
  SessionIdParamsSchema,
  SessionsCreateOutputSchema
} from '../../../shared/schemas/api'
import { openPastSessionForCaller } from '../pastSessions'
import { defineCommand } from '../registry'

export const pastSessionsOpenCommand = defineCommand({
  id: 'past.open',
  method: 'POST',
  path: '/v1/past-sessions/{id}/open',
  summary: 'Reopen an archived card (resume its claude conversation)',
  description:
    '`id` is a Past session id from `GET /v1/past-sessions`; the body is empty (`{}` or none). ' +
    'The card comes back in its own workspace with its folder, name and surviving tags, and the ' +
    "desktop's view does not change. Answers the ids to follow it, like `POST /v1/sessions` " +
    '(`sessionId` is the same id). 404 `session_not_found`: no such record (or its workspace is ' +
    'gone). 409 `already_open`: the card is on the board now. 409 `folder_missing`: its folder ' +
    'no longer exists. 409 `transcript_missing`: claude no longer has the conversation. 409 ' +
    '`session_running_elsewhere`: a claude the app did not start runs it. 503 `claude_version` / ' +
    '`hooks_unavailable`: retry once the app can launch.',
  params: SessionIdParamsSchema,
  query: EmptySchema,
  body: EmptySchema,
  output: SessionsCreateOutputSchema,
  successStatus: 201,
  errorStatuses: [400, 401, 404, 409, 503],
  // No `no_window` gate: main spawns the pty itself.
  async handler(ctx, { params }) {
    return openPastSessionForCaller(ctx, params.id)
  }
})
