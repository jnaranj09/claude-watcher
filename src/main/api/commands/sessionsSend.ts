// Programmatic API — `POST /v1/sessions/{id}/messages` (scripted sessions, ADR 0005). The one
// route that takes a caller's own words: one line, typed into a card the operator marked
// `Scripted` and submitted only when claude's input box shows exactly that line.
//
// It decides nothing about the card (ruling R13): `ctx.sendToSession` finds the terminal and runs
// the ONE guarded send core (`send/sendWiring.ts`), the same one `send_to_session` uses, and this
// file only maps the answer to a status. No window is needed and the desktop's view never changes.
//
// NEVER-LOG-THE-VALUE: the text is sensitive. Nothing here logs it, and a refusal is the core's
// code alone. [.claude/rules/zod-boundaries.md; src/shared/schemas/send.ts]
import {
  SessionsSendBodySchema,
  SessionsSendOutputSchema,
  SessionsSendParamsSchema
} from '../../../shared/schemas/send'
import { EmptySchema } from '../../../shared/schemas/api'
import { SEND_RETRYABLE, type SendRefusal } from '../../send/guardedSend'
import { defineCommand } from '../registry'

/** 403: the card may never be sent to. 404: no such session. 409: it cannot take the text now. */
const REFUSAL_STATUS = {
  session_not_found: 404,
  session_not_scripted: 403,
  session_not_live: 409,
  claude_untested: 409,
  input_not_ready: 409,
  input_has_draft: 409,
  input_recent: 409,
  send_in_progress: 409,
  send_not_confirmed: 409,
  send_left_in_box: 409
} as const satisfies Readonly<Record<SendRefusal | 'session_not_found', 403 | 404 | 409>>

/** The codes `REFUSAL_STATUS` answers 409. */
type ConflictCode = {
  [K in keyof typeof REFUSAL_STATUS]: (typeof REFUSAL_STATUS)[K] extends 409 ? K : never
}[keyof typeof REFUSAL_STATUS]

/** Why each 409 refusal happened, as the description says it after the code, in doc order. Keyed
 *  by every 409 code, so a new one cannot drop out of the description: the type checker asks for
 *  its reason. */
const CONFLICT_WHY: Readonly<Record<ConflictCode, string>> = {
  session_not_live: 'the session is not running',
  input_not_ready: 'claude is not waiting at its prompt',
  input_has_draft: 'the operator has a draft there',
  input_recent: 'the operator typed a moment ago',
  send_in_progress: 'another send to this card is running',
  send_not_confirmed: 'the line did not show; nothing was left',
  send_left_in_box: "the line may still sit in the card's prompt; the operator must clear it",
  claude_untested:
    'sends are not tested with the installed claude version, or that version cannot be read'
}

const isConflictCode = (code: string): code is ConflictCode => Object.hasOwn(CONFLICT_WHY, code)

/** The 409 codes in the retry class `retryable` (`SEND_RETRYABLE`, the one owner), each with its
 *  reason. */
function conflictList(retryable: boolean): string {
  return Object.keys(CONFLICT_WHY)
    .filter(isConflictCode)
    .filter((code) => SEND_RETRYABLE[code] === retryable)
    .map((code) => `\`${code}\` (${CONFLICT_WHY[code]})`)
    .join(', ')
}

export const sessionsSendCommand = defineCommand({
  id: 'sessions.send',
  method: 'POST',
  path: '/v1/sessions/{id}/messages',
  summary: 'Type one line into a scripted card and submit it',
  description:
    '`id` is a session id from `GET /v1/sessions`; only a card with `scripted: true` takes text. ' +
    'The app pastes the line into an empty input box and presses Enter only when the box shows ' +
    'exactly that line. 202: submitted. The desktop view does not change. ' +
    '404 `session_not_found`: no running session has that id. 403 `session_not_scripted`: the ' +
    `card takes no sent text. 409, retry later: ${conflictList(true)}. ` +
    `409, do not retry: ${conflictList(false)}.`,
  params: SessionsSendParamsSchema,
  query: EmptySchema,
  body: SessionsSendBodySchema,
  output: SessionsSendOutputSchema,
  successStatus: 202,
  errorStatuses: [400, 401, 403, 404, 409],
  async handler(ctx, { params, body }) {
    const result = await ctx.sendToSession(params.id, body.text)
    if (result.ok) return { ok: true, status: 202, body: { sent: true } }
    return { ok: false, status: REFUSAL_STATUS[result.code], code: result.code }
  }
})
