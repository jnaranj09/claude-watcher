// Chat mode's layer over a live terminal (spec 2026-12-23 "Phone"), top to bottom: the conversation
// with its tail, Stop's notice, and the message box with `Stop` and `Send`; an exited terminal shows
// `exitPanel` in place of the box. It is drawn OVER the terminal and makes its own room for the
// keyboard, as padding inside itself (`useKeyboardRoom`), so nothing under it changes size (I20,
// R8).
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useColors } from '../ui/theme'
import { ChatInput } from './ChatInput'
import { ChatNotice, useChatNotice } from './ChatNotice'
import { ChatTail } from './ChatTail'
import { ChatView } from './ChatView'
import { useChatInputStore } from './chatInputStore'
import { StopButton } from './StopButton'
import { useKeyboardRoom } from './useKeyboardRoom'

export interface ChatLayerProps {
  terminalId: string
  target: ChatTarget
  /** The `New session` panel of an exited terminal; null while it runs. */
  exitPanel: ReactNode
}

export function ChatLayer({ terminalId, target, exitPanel }: ChatLayerProps): React.JSX.Element {
  const c = useColors()
  const { notice, onStop, onStopResult } = useChatNotice(terminalId)
  const connected = useConnectionStore((s) => s.state === 'connected')
  const working = useBoardStore(
    (s) => selectByTerminal(s.sessions, terminalId)?.status === 'Working'
  )
  const pending = useChatInputStore((s) => s.entries[terminalId]?.pending)
  const hasTail = (pending?.length ?? 0) > 0 || (connected && working)
  const sendingId = pending?.find((m) => m.state.kind === 'sending')?.id ?? null
  const { ref, onLayout, room } = useKeyboardRoom()
  /** What the keyboard leaves of the layer. */
  const [bodyHeight, setBodyHeight] = useState<number | null>(null)

  return (
    <View
      ref={ref}
      testID="chat-layer"
      onLayout={onLayout}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: room,
        backgroundColor: c.bg
      }}
    >
      {/* The notice's and the field's share of the height is a third of what the keyboard leaves. */}
      <View
        testID="chat-body"
        style={{ flex: 1 }}
        onLayout={(e) => setBodyHeight(e.nativeEvent.layout.height)}
      >
        <ChatView
          target={target}
          sendingId={sendingId}
          tail={
            hasTail ? <ChatTail terminalId={terminalId} exited={exitPanel !== null} /> : undefined
          }
        />
        <ChatNotice notice={notice} />
        {exitPanel ?? (
          <ChatInput
            terminalId={terminalId}
            maxTextHeight={bodyHeight === null ? undefined : bodyHeight / 3}
            stop={<StopButton terminalId={terminalId} onStop={onStop} onResult={onStopResult} />}
          />
        )}
      </View>
    </View>
  )
}
