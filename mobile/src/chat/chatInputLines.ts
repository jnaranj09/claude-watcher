// What Chat says about a text and its rpcs (spec 2026-12-23 "Texts"): why a text cannot go from
// Chat, the reason under a message that was not sent, and the line for a failed Stop.
import {
  CHAT_SEND_REFUSALS,
  CHAT_STOP_REFUSALS,
  type ChatSendRefusal,
  type ChatStopRefusal
} from '@shared/remote/chatInput'
import { SendTextSchema } from '@shared/schemas/send'
import { WORDS } from '../copy'
import type { RpcFailureCode } from '../connection/rpc'

/** Why Send is off for this text; null for a text that can go, and for a blank box (no reason
 *  shows). */
export function textProblem(text: string): 'too_long' | 'terminal_only' | null {
  // The schema's first issue names the most basic broken rule.
  const rule = SendTextSchema.safeParse(text).error?.issues[0]?.message
  if (rule === undefined || rule === 'text_empty') return null
  return rule === 'text_too_long' ? 'too_long' : 'terminal_only'
}

/** Null: `Not sent` and `Try again` say enough. */
const SEND_REASONS: Record<ChatSendRefusal, string | null> = {
  session_not_live: WORDS.sessionNotRunning,
  claude_untested: WORDS.chatClaudeUntested,
  input_not_ready: WORDS.claudeNotReady,
  input_has_draft: WORDS.draftInTerminal,
  input_recent: null,
  send_in_progress: null,
  send_not_confirmed: null,
  send_left_in_box: WORDS.leftInTerminal,
  input_no_room: WORDS.noRoomInTerminal
}

const STOP_LINES: Record<ChatStopRefusal, string | null> = {
  session_not_live: WORDS.sessionNotRunning,
  // The top bar's status has already changed.
  not_working: null,
  stop_recent: WORDS.stopFailedRetry,
  stop_menu_open: WORDS.stopMenuOpen
}

const isOneOf = <T extends string>(codes: readonly T[], code: string): code is T =>
  (codes as readonly string[]).includes(code)

export function sendReason(code: RpcFailureCode): string | null {
  return isOneOf(CHAT_SEND_REFUSALS, code) ? SEND_REASONS[code] : null
}

/** Null: show nothing. */
export function stopLine(code: RpcFailureCode): string | null {
  return isOneOf(CHAT_STOP_REFUSALS, code) ? STOP_LINES[code] : WORDS.stopFailed
}
