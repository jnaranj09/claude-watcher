// What the Chat message box says (spec 2026-12-22 "Texts"): why a text cannot go from Chat, and the
// line for a failed Send or Stop. `terminal`: the line offers the `Terminal` button.
import {
  CHAT_SEND_REFUSALS,
  CHAT_STOP_REFUSALS,
  type ChatSendRefusal,
  type ChatStopRefusal
} from '@shared/remote/chatInput'
import { SendTextSchema } from '@shared/schemas/send'
import { WORDS } from '../copy'
import type { RpcFailureCode } from '../connection/rpc'

export interface Line {
  line: string
  terminal: boolean
}

/** Why Send is off for this text; null for a text that can go, and for a blank box (no reason
 *  shows). */
export function textProblem(text: string): 'too_long' | 'terminal_only' | null {
  // The schema's first issue names the most basic broken rule.
  const rule = SendTextSchema.safeParse(text).error?.issues[0]?.message
  if (rule === undefined || rule === 'text_empty') return null
  return rule === 'text_too_long' ? 'too_long' : 'terminal_only'
}

const inTerminal = (line: string): Line => ({ line, terminal: true })
const only = (line: string): Line => ({ line, terminal: false })

const retrySend = only(WORDS.sendFailedRetry)
const noAnswer = inTerminal(WORDS.noAnswerToSend)

const SEND_LINES: Record<ChatSendRefusal, Line> = {
  session_not_live: only(WORDS.sessionNotRunning),
  claude_untested: inTerminal(WORDS.chatClaudeUntested),
  input_not_ready: inTerminal(WORDS.claudeNotReady),
  input_has_draft: inTerminal(WORDS.draftInTerminal),
  input_recent: retrySend,
  send_in_progress: retrySend,
  send_not_confirmed: retrySend,
  send_left_in_box: inTerminal(WORDS.leftInTerminal),
  input_no_room: inTerminal(WORDS.noRoomInTerminal)
}

const STOP_LINES: Record<ChatStopRefusal, Line | null> = {
  session_not_live: only(WORDS.sessionNotRunning),
  // The status row has already changed.
  not_working: null,
  stop_recent: only(WORDS.stopFailedRetry),
  stop_menu_open: inTerminal(WORDS.stopMenuOpen)
}

const isOneOf = <T extends string>(codes: readonly T[], code: string): code is T =>
  (codes as readonly string[]).includes(code)

export function sendLine(code: RpcFailureCode): Line {
  if (code === 'rpc_timeout' || code === 'not_connected') return noAnswer
  return isOneOf(CHAT_SEND_REFUSALS, code) ? SEND_LINES[code] : only(WORDS.sendFailed)
}

/** Null: show nothing. */
export function stopLine(code: RpcFailureCode): Line | null {
  return isOneOf(CHAT_STOP_REFUSALS, code) ? STOP_LINES[code] : only(WORDS.stopFailed)
}
