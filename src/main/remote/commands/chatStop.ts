// Remote command `chat.stop` (spec 2026-12-22 "Main: Stop"): one Esc into a Working card's
// terminal, or a refusal that says why not (`send/stopTurn.ts`).
import { ChatStopBodySchema, ChatStopOutputSchema } from '../../../shared/remote/chatInput'
import { EmptySchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const chatStopCommand = defineCommand({
  id: 'chat.stop',
  method: 'POST',
  path: '/remote/chat/stop',
  summary: 'Stop the current turn of a card',
  params: EmptySchema,
  query: EmptySchema,
  body: ChatStopBodySchema,
  output: ChatStopOutputSchema,
  successStatus: 200,
  errorStatuses: [400, 409, 500],
  async handler(ctx, { body }) {
    const r = await ctx.phoneChat.stop(body.terminalId)
    return r.ok
      ? { ok: true, status: 200, body: { stopped: true as const } }
      : { ok: false, status: 409, code: r.code }
  }
})
