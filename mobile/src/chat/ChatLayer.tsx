// Chat mode's layer over a live terminal (spec 2026-12-22 "Phone"), top to bottom: the conversation,
// the one notice, the status row with `Stop` beside it, and the message box; an exited terminal shows
// `exitPanel` in place of the last two rows. It is drawn OVER the terminal and makes its own room for
// the keyboard, as padding inside itself (`useKeyboardRoom`), so nothing under it changes size (I20,
// R8). With the keyboard open an Idle status row,
// which has nothing to act on, gives up its height.
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useKeyboardOpen } from '../screens/useKeyboard'
import { useColors } from '../ui/theme'
import { ChatInput } from './ChatInput'
import { ChatNotice, useChatNotice } from './ChatNotice'
import { ChatStatusRow } from './ChatStatusRow'
import { ChatView } from './ChatView'
import { StopButton } from './StopButton'
import { useKeyboardRoom } from './useKeyboardRoom'

export interface ChatLayerProps {
  terminalId: string
  target: ChatTarget
  /** The `New session` panel of an exited terminal; null while it runs. */
  exitPanel: ReactNode
  onTerminal: () => void
}

export function ChatLayer({
  terminalId,
  target,
  exitPanel,
  onTerminal
}: ChatLayerProps): React.JSX.Element {
  const c = useColors()
  const { notice, onStop, onStopResult } = useChatNotice(terminalId)
  const connected = useConnectionStore((s) => s.state === 'connected')
  const idle = useBoardStore((s) => selectByTerminal(s.sessions, terminalId)?.column === 'idle')
  const rowHidden = useKeyboardOpen() && connected && idle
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
        <ChatView target={target} />
        <ChatNotice notice={notice} onTerminal={onTerminal} />
        {exitPanel ?? (
          <>
            <View style={{ flexDirection: 'row' }}>
              {rowHidden ? null : <ChatStatusRow terminalId={terminalId} onTerminal={onTerminal} />}
              <StopButton terminalId={terminalId} onStop={onStop} onResult={onStopResult} />
            </View>
            <ChatInput
              terminalId={terminalId}
              onTerminal={onTerminal}
              maxFieldHeight={bodyHeight === null ? undefined : bodyHeight / 3}
            />
          </>
        )}
      </View>
    </View>
  )
}
