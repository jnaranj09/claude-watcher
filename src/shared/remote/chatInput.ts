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
