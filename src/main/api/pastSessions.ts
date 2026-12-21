// Past sessions for a caller — the ONE selection and the ONE Open answer that both doors use: the
// local API (`GET /v1/past-sessions`, `POST /v1/past-sessions/{id}/open`) and the phone
// (`past.list`, `past.open`). Each door keeps only its own field projection and output shape.
//
// The Open sends a record id only: main resolves folder, name, workspace and tags from its own
// record through the desktop's Open decision (`ctx.pastSessions.open` → `openPastSession`, the
// seams `CH.pastSessionOpen` binds). The retryable 503 gates run first (the `sessions.launch`
// precedent), so a refused request never opens anything. An Open never changes the desktop's view:
// the resumed card lands in its record's workspace through `hub.launchAndSpawn`, registry only.
//
// NEVER-LOG-THE-VALUE: record names and folders are operator text; this file logs nothing.
import type { PastSession } from '../../shared/schemas/pastSession'
import { isFolderMissing } from '../pty/launchSession'
import type { PastSessionOpenOutcome } from '../pty/pastSessionOpen'
import type { ApiContext, ApiErr, ApiResult } from './registry'

/** An Open refusal as a caller's answer. `not_found` is `session_not_found` on the wire. */
function refusal(code: Extract<PastSessionOpenOutcome, { ok: false }>['code']): ApiErr {
  switch (code) {
    case 'not_found':
      return { ok: false, status: 404, code: 'session_not_found' }
    case 'folder_missing':
      return { ok: false, status: 409, code: 'folder_missing' }
    case 'already_open':
      return { ok: false, status: 409, code: 'already_open' }
    case 'transcript_missing':
      return { ok: false, status: 409, code: 'transcript_missing' }
    case 'session_running_elsewhere':
      return { ok: false, status: 409, code: 'session_running_elsewhere' }
  }
}

/**
 * The Past sessions a caller may see, newest end first: the store's `list()` (live records and
 * records of a missing workspace already hidden), narrowed to one workspace when asked. An unknown
 * workspace is 404 `workspace_not_found`, not `[]`: a stale id must not read as "nothing there".
 */
export function selectPastSessions(
  ctx: ApiContext,
  workspaceId: string | undefined
): ApiResult<PastSession[]> {
  if (workspaceId !== undefined && ctx.workspaces.get(workspaceId) === null) {
    return { ok: false, status: 404, code: 'workspace_not_found' }
  }
  const sessions = ctx.pastSessions
    .list()
    .filter((r) => workspaceId === undefined || r.workspaceId === workspaceId)
    .sort((a, b) => b.endedAt - a.endedAt)
  return { ok: true, status: 200, body: sessions }
}

/** What a successful Open hands a caller: the resumed session (a resume keeps the record id),
 *  its terminal and the workspace it landed in. */
export interface PastSessionOpened {
  sessionId: string
  terminalId: string
  workspaceId: string
}

/**
 * Resume one Past session by record id. Gates first (503 `claude_version`, then 503
 * `hooks_unavailable`), then the desktop's Open decision and its refusals, then a folder that
 * vanished between the check and the launch (409 `folder_missing`). Any other throw is the
 * caller's router's 500 `internal`.
 */
export function openPastSessionForCaller(
  ctx: ApiContext,
  id: string
): ApiResult<PastSessionOpened> {
  if (!ctx.claudeVersionAllowsLaunch()) return { ok: false, status: 503, code: 'claude_version' }
  if (!ctx.hooksListening()) return { ok: false, status: 503, code: 'hooks_unavailable' }
  let out: PastSessionOpenOutcome
  try {
    out = ctx.pastSessions.open(id)
  } catch (e) {
    // The launch service's own preflight (the folder vanished since the Open check).
    if (isFolderMissing(e)) return { ok: false, status: 409, code: 'folder_missing' }
    throw e
  }
  if (!out.ok) return refusal(out.code)
  return {
    ok: true,
    status: 201,
    body: { sessionId: id, terminalId: out.terminalId, workspaceId: out.workspaceId }
  }
}
