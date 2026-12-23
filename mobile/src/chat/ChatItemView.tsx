// One chat item (spec 2026-12-16 "Phone" Rendering, Copy, Links; `### Texts`): a prompt (selectable,
// no Copy, E21), a command, an answer (its blocks, the long-message note when `cut` or
// `blocksCut`, and its toolbar: Copy, on the left), a tool fold (names only, never output) or a marker line.
//
// An answer's Copy copies `raw`, or, when `cut`, the whole text from `chat.item` (at most
// `CHAT_COPY_MAX`, main refuses more with `too_large`). A failed copy's line, and a link no app
// opened, go to `onCopyFailed` (the view's Banner). The link sheet lives here, mounted only while a link is
// picked.
import { useState } from 'react'
import copyPng from '../../assets/icons/copy.png'
import { View } from 'react-native'
import type { ChatItem, ChatTarget } from '@shared/remote/chat'
import { WORDS } from '../copy'
import { useClient } from '../screens/ClientContext'
import { Text } from '../ui/Text'
import { useColors } from '../ui/theme'
import { shape, space, touch } from '../ui/tokens'
import { ChatBlocks } from './ChatBlocks'
import { loadChatItem } from './chatData'
import { CopyButton } from './CopyButton'
import { LinkSheet } from './LinkSheet'

export interface ChatItemViewProps {
  item: ChatItem
  target: ChatTarget
  onCopyFailed: (line: string) => void
  /** A message or code block copy succeeded (the view drops an older failure line). */
  onCopied?: (() => void) | undefined
}

type Answer = Extract<ChatItem, { kind: 'answer' }>

function AnswerView({
  item,
  target,
  onCopyFailed,
  onCopied
}: ChatItemViewProps & { item: Answer }) {
  const client = useClient()
  const [link, setLink] = useState<URL | null>(null)
  const messageText = (): string | Promise<string> =>
    item.cut ? loadChatItem(client, target, item.id) : item.raw
  return (
    <View style={{ gap: space.sm }}>
      <ChatBlocks
        blocks={item.blocks}
        itemId={item.id}
        messageText={messageText}
        onCopyFailed={onCopyFailed}
        onCopied={onCopied}
        onLink={setLink}
      />
      {item.cut || item.blocksCut ? (
        <Text variant="bodySmall" tone="onVar">
          {WORDS.longMessage}
        </Text>
      ) : null}
      {/* The answer's toolbar (owner 2026-12-17): its tools sit on the left, Copy first. */}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-start', gap: touch.gap }}>
        <CopyButton
          label={WORDS.copy}
          icon={copyPng}
          testID={`chat-copy-${item.id}`}
          getText={messageText}
          onFailed={onCopyFailed}
          onCopied={onCopied}
        />
      </View>
      {link !== null ? (
        <LinkSheet url={link} onClose={() => setLink(null)} onFailed={onCopyFailed} />
      ) : null}
    </View>
  )
}

function Marker({ line }: { line: string }): React.JSX.Element {
  return (
    <Text variant="bodySmall" tone="onVar">
      {line}
    </Text>
  )
}

export function ChatItemView(props: ChatItemViewProps): React.JSX.Element {
  const c = useColors()
  const { item } = props
  switch (item.kind) {
    case 'prompt':
      return (
        <View
          style={{
            alignSelf: 'flex-end',
            maxWidth: '85%',
            backgroundColor: c.surfHi,
            borderRadius: shape.lg,
            paddingHorizontal: space.lg,
            paddingVertical: space.md
          }}
        >
          <Text variant="chatBody" selectable hug>
            {item.text}
          </Text>
        </View>
      )
    case 'command':
      return (
        <Text variant="bodyMedium" tone="onVar" mono selectable>
          {item.name}
        </Text>
      )
    case 'answer':
      return <AnswerView {...props} item={item} />
    case 'tools':
      return <Marker line={WORDS.ranTools(item.count, item.names, item.more)} />
    case 'interrupted':
      return <Marker line={WORDS.interrupted} />
    case 'apiError':
      return <Marker line={WORDS.apiError} />
    case 'compacted':
      return <Marker line={WORDS.compacted} />
  }
}
