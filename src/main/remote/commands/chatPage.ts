// Remote command `chat.page` (spec 2026-12-16 "Wire (protocol v7)"): one page of the phone Chat
// view, newest first, or the page before a cursor. The body names a target (a terminal id or a
// Past record id) and never a path (I6); main finds the transcript itself (`chat/chatSource.ts`).
// A refusal is the service's own `{ status, code }`, answered as it is.
import { ChatPageBodySchema, ChatPageSchema } from '../../../shared/remote/chat'
import { EmptySchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const chatPageCommand = defineCommand({
  id: 'chat.page',
  method: 'POST',
  path: '/remote/chat/page',
  summary: 'Read one page of a session’s conversation',
  params: EmptySchema,
  query: EmptySchema,
  body: ChatPageBodySchema,
  output: ChatPageSchema,
  successStatus: 200,
  errorStatuses: [400, 404, 409, 500],
  async handler(ctx, { body }) {
    const r = await ctx.chat.page(body.target, body.before)
    return r.ok ? { ok: true, status: 200, body: r.body } : r
  }
})
