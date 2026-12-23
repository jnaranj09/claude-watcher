// The wire of the phone's Chat Send and Stop (spec 2026-12-22 "Main: the phone's commands"): the
// bodies and answers of `chat.send` and `chat.stop`. The text is SENSITIVE: never log or echo it.
// Pure shared module: the phone app imports it too.
import { z } from 'zod'
import { SendTextSchema } from '../schemas/send'
import { TerminalIdSchema } from './protocol'

export const ChatSendBodySchema = z
  .object({ terminalId: TerminalIdSchema, text: SendTextSchema })
  .strict()
export const ChatSendOutputSchema = z.object({ sent: z.literal(true) }).strict()

export const ChatStopBodySchema = z.object({ terminalId: TerminalIdSchema }).strict()
export const ChatStopOutputSchema = z.object({ stopped: z.literal(true) }).strict()

/** The 409 codes of `chat.send`: the phone words each one. */
export const CHAT_SEND_REFUSALS = [
  'session_not_live',
  'claude_untested',
  'input_not_ready',
  'input_has_draft',
  'input_recent',
  'send_in_progress',
  'send_not_confirmed',
  'send_left_in_box',
  'input_no_room'
] as const
export type ChatSendRefusal = (typeof CHAT_SEND_REFUSALS)[number]

/** The 409 codes of `chat.stop`. */
export const CHAT_STOP_REFUSALS = [
  'session_not_live',
  'not_working',
  'stop_recent',
  'stop_menu_open'
] as const
export type ChatStopRefusal = (typeof CHAT_STOP_REFUSALS)[number]
