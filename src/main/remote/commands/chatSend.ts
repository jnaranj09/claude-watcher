// Remote command `chat.send` (spec 2026-12-22 "Main: the phone's commands", ADR 0006): type one
// line into the terminal's card and submit it, through the phone's door of the guarded send. A
// refusal is the send's own code; the text is never logged or echoed.
import { ChatSendBodySchema, ChatSendOutputSchema } from '../../../shared/remote/chatInput'
import { EmptySchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const chatSendCommand = defineCommand({
  id: 'chat.send',
  method: 'POST',
  path: '/remote/chat/send',
  summary: 'Send one line into a card',
  params: EmptySchema,
  query: EmptySchema,
  body: ChatSendBodySchema,
  output: ChatSendOutputSchema,
  successStatus: 200,
  errorStatuses: [400, 409, 500],
  async handler(ctx, { body }) {
    const r = await ctx.phoneChat.send(body.terminalId, body.text)
    return r.ok
      ? { ok: true, status: 200, body: { sent: true as const } }
      : { ok: false, status: 409, code: r.code }
  }
})
