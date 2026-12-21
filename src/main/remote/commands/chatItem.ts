// Remote command `chat.item` (spec 2026-12-16 "Wire (protocol v7)"): the full text of one answer,
// for the phone's Copy. The item id comes from a page; main re-reads that one line and refuses an
// id the file no longer matches (`item_stale`) or a text over the copy cap (`too_large`, 413).
import { ChatItemBodySchema, ChatItemTextSchema } from '../../../shared/remote/chat'
import { EmptySchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const chatItemCommand = defineCommand({
  id: 'chat.item',
  method: 'POST',
  path: '/remote/chat/item',
  summary: 'Read the full text of one answer',
  params: EmptySchema,
  query: EmptySchema,
  body: ChatItemBodySchema,
  output: ChatItemTextSchema,
  successStatus: 200,
  errorStatuses: [400, 404, 409, 413, 500],
  async handler(ctx, { body }) {
    const r = await ctx.chat.item(body.target, body.itemId)
    return r.ok ? { ok: true, status: 200, body: r.body } : r
  }
})
