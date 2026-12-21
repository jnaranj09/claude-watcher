// The Chat view's two remote commands (spec "Wire", F17) over `client.request`, each answer checked
// with the schema main validated it against (fail-closed: an answer that does not parse is a
// `BadAnswerError`, and nothing of it is logged). A refusal rejects with the client's `RpcError`.
import {
  ChatItemTextSchema,
  ChatPageSchema,
  type ChatItemBody,
  type ChatPage,
  type ChatPageBody,
  type ChatTarget
} from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { BadAnswerError } from '../screens/remoteData'

type Requester = Pick<Client, 'request'>

/** The newest page (no `before`), or the page older than the cursor `before`. */
export async function loadChatPage(
  client: Requester,
  target: ChatTarget,
  before?: string
): Promise<ChatPage> {
  const body: ChatPageBody = before === undefined ? { target } : { target, before }
  const parsed = ChatPageSchema.safeParse(await client.request('chat.page', { body }))
  if (!parsed.success) throw new BadAnswerError('chat.page')
  return parsed.data
}

/** The whole markdown of one `answer` item (what `Copy` copies when the held `raw` is cut). */
export async function loadChatItem(
  client: Requester,
  target: ChatTarget,
  itemId: string
): Promise<string> {
  const body: ChatItemBody = { target, itemId }
  const parsed = ChatItemTextSchema.safeParse(await client.request('chat.item', { body }))
  if (!parsed.success) throw new BadAnswerError('chat.item')
  return parsed.data.text
}
