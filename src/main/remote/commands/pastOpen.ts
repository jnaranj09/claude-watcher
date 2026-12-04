// Remote command `past.open` (spec 2026-12-01 phone past sessions): the phone resumes a Past
// session on the desktop. It sends the record id only; main resolves folder, name, workspace and
// tags from its own record through the desktop's Open decision (`openPastSession`, the same seams
// `CH.pastSessionOpen` binds). The retryable 503 gates run first (the `sessions.launch` precedent),
// so a refused request never opens anything. An Open never changes the desktop's view: the resumed
// card lands in its record's workspace and nothing switches, focuses or raises.
import { EmptySchema, TerminalIdBodySchema } from '../../../shared/schemas/api'
import { PastOpenBodySchema } from '../../../shared/schemas/pastSession'
import { isFolderMissing } from '../../pty/launchSession'
import type { PastSessionOpenOutcome } from '../../pty/pastSessionOpen'
import { defineCommand, type ApiErr } from '../../api/registry'

/** An Open refusal as the phone's answer. `not_found` is `session_not_found` on the wire. */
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
    if (!ctx.claudeVersionAllowsLaunch()) return { ok: false, status: 503, code: 'claude_version' }
    if (!ctx.hooksListening()) return { ok: false, status: 503, code: 'hooks_unavailable' }
    let out: PastSessionOpenOutcome
    try {
      out = ctx.pastSessions.open(body.id)
    } catch (e) {
      // The launch service's own preflight (the folder vanished since the Open check).
      if (isFolderMissing(e)) return { ok: false, status: 409, code: 'folder_missing' }
      throw e
    }
    if (!out.ok) return refusal(out.code)
    return { ok: true, status: 201, body: { terminalId: out.terminalId } }
  }
})
