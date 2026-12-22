// The one tool the sessions MCP server serves (spec 2026-12-21 scripted sessions, "MCP server"):
// `send_to_session`, which types one line into a scripted card through the ONE guarded send core
// (`guardedSend.ts`, built in `sendWiring.ts`). Only a session launched with `Can send to sessions`
// holds a token for it (`sessionsLaunch.ts`).
//
// The caller is an AI agent sending arbitrary input, so its arguments pass one `.strict()` Zod
// `safeParse`, the text through `SendTextSchema` (the same rule as the API's `sessions.send`); a
// failure is the `invalid_request` result. The grant names the caller: a send to its own session
// is `cannot_send_to_self`, refused before the core is called. Every other answer is the core's.
//
// A result is text from one fixed table, `Sent.` or `Not sent: <code>. <line>.`: never the
// caller's text (invariant I5), and every refusal carries its `code`, the one thing the endpoint
// logs.
import { z } from 'zod'
import { SEND_TEXT_MAX, SendTextSchema } from '../../shared/schemas/send'
import type { McpToolDef, McpToolOutcome, McpTools } from '../mcp/mcpEndpoint'
import type { SendRefusal, SendToSession } from './guardedSend'

/** Re-exported for this module's committed tests, which import it from here; the type lives with
 *  `SendResult` in `guardedSend.ts`. */
export type { SendToSession } from './guardedSend'

export type SessionsGrant = { sessionId: string }

export const SESSIONS_MCP_SERVER_NAME = 'claude-watcher-sessions'
export const SESSIONS_TOOLS = ['send_to_session'] as const
const [SEND_TO_SESSION] = SESSIONS_TOOLS

/** Every code a `send_to_session` result can name. */
export type SessionsRefusal =
  | SendRefusal
  | 'session_not_found'
  | 'cannot_send_to_self'
  | 'invalid_request'

/** What claude reads when the text was sent. */
export const SENT_TEXT = 'Sent.'

/** One line per code, read by the calling agent after `Not sent: <code>.` (never the text). A
 *  core refusal's line says `try again` exactly when `SEND_RETRYABLE` calls it retryable. */
export const NOT_SENT_LINES: Readonly<Record<SessionsRefusal, string>> = {
  invalid_request: `The text must be one line of 1 to ${SEND_TEXT_MAX} characters, not blank, not starting with !, and not a bare slash command`,
  cannot_send_to_self: 'A session cannot send to itself',
  session_not_found: 'No running session has that id',
  session_not_live: 'That session is not running; try again later',
  session_not_scripted: 'That session is not scripted, so it takes no sent text',
  claude_untested: "That session's claude version is not tested for sends; do not retry",
  input_not_ready: 'That session is not waiting at its prompt; try again later',
  input_has_draft: 'The operator has a draft in that session; try again later',
  input_recent: 'The operator typed in that session a moment ago; try again later',
  send_in_progress: 'Another send to that session is in progress; try again later',
  send_not_confirmed:
    "Your text did not show in that session's prompt and nothing was left; try again",
  send_left_in_box: "Your text may still be in that session's prompt; the operator must clear it"
}

/** The result text of a refusal: `Not sent: <code>. <line>.` */
export function notSentText(code: SessionsRefusal): string {
  return `Not sent: ${code}. ${NOT_SENT_LINES[code]}.`
}

/** Longer than any session id the app mints (a UUID); a bound on what the agent sends. */
const SESSION_ID_MAX = 200

const SendToSessionArgsSchema = z
  .object({ sessionId: z.string().min(1).max(SESSION_ID_MAX), text: SendTextSchema })
  .strict()

const SEND_TO_SESSION_DEF: McpToolDef = {
  name: SEND_TO_SESSION,
  description:
    'Type one line into another running claude session that the operator marked Scripted, and ' +
    'press Enter only once its prompt shows exactly that text. The session must be waiting at an ' +
    'empty prompt; otherwise nothing is sent and the result says why and whether to try again. ' +
    `One line of 1 to ${SEND_TEXT_MAX} characters, not starting with !, not a bare slash command.`,
  inputSchema: {
    type: 'object',
    properties: {
      sessionId: { type: 'string', description: "The target session's id." },
      text: { type: 'string', description: 'The one line to type.' }
    },
    required: ['sessionId', 'text'],
    additionalProperties: false
  }
}

const refused = (code: SessionsRefusal): McpToolOutcome => ({
  kind: 'result',
  text: notSentText(code),
  isError: true,
  code
})

export function createSessionsTools(deps: {
  sendToSession: SendToSession
}): McpTools<SessionsGrant, Promise<McpToolOutcome>> {
  async function sendToSession(args: unknown, grant: SessionsGrant): Promise<McpToolOutcome> {
    const parsed = SendToSessionArgsSchema.safeParse(args)
    if (!parsed.success) return refused('invalid_request')
    const { sessionId, text } = parsed.data
    if (sessionId === grant.sessionId) return refused('cannot_send_to_self')
    const out = await deps.sendToSession(sessionId, text)
    if (!out.ok) return refused(out.code)
    return { kind: 'result', text: SENT_TEXT, isError: false }
  }

  return {
    list: () => [SEND_TO_SESSION_DEF],
    call: (name, args, grant) =>
      name === SEND_TO_SESSION
        ? sendToSession(args, grant)
        : Promise.resolve({ kind: 'invalid_params' })
  }
}
