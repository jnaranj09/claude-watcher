// What the Chat draws after the conversation's last item (spec 2026-12-23 "Phone", M3): the pending
// bubbles and claude's dots, as `chatTail` orders them. It reads the activity itself, so that the
// frame a second re-renders the tail and not the whole list. A request goes out only from a tap on
// `Try again` here.
import { View } from 'react-native'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useClient } from '../screens/ClientContext'
import { ActivityDots } from '../ui/ActivityDots'
import { space } from '../ui/tokens'
import { useActivity } from './activityStore'
import { useChatInputStore, type PendingMessage } from './chatInputStore'
import { chatKey, useChatStore } from './chatStore'
import { chatTail, type TailBubble } from './chatTail'
import { PendingBubble } from './PendingBubble'

const NO_PENDING: readonly PendingMessage[] = []
const NO_QUEUED: readonly string[] = []

export interface ChatTailProps {
  terminalId: string
  /** The exit panel stands in place of the box. */
  exited: boolean
}

export function ChatTail({ terminalId, exited }: ChatTailProps): React.JSX.Element {
  const client = useClient()
  const pending = useChatInputStore((s) => s.entries[terminalId]?.pending ?? NO_PENDING)
  const key = chatKey({ kind: 'live', terminalId })
  const queued = useChatStore((s) => s.entries[key]?.queued ?? NO_QUEUED)
  const status = useBoardStore((s) => selectByTerminal(s.sessions, terminalId)?.status)
  const connected = useConnectionStore((s) => s.state === 'connected')
  const tail = chatTail({
    pending,
    queued,
    working: status === 'Working',
    needsAnswer: status === 'NeedsPermission',
    connected,
    exited,
    ...useActivity(terminalId)
  })

  const bubble = (b: TailBubble): React.JSX.Element => (
    <PendingBubble
      key={b.message.id}
      bubble={b}
      exited={exited}
      onRetry={(id) => void useChatInputStore.getState().retry(terminalId, id, client)}
      onTakeBack={(id) => useChatInputStore.getState().takeBack(terminalId, id)}
    />
  )
  const { dots } = tail

  return (
    <View testID="chat-tail" style={{ gap: space.xxl }}>
      {tail.above.map(bubble)}
      {dots === null ? null : (
        <ActivityDots
          state={dots.state}
          line={dots.quietFor === null ? null : WORDS.nothingNewFor(dots.quietFor)}
        />
      )}
      {tail.below.map(bubble)}
    </View>
  )
}
