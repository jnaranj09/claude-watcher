// Chat mode's layer over a live terminal (spec 2026-12-22 "Phone"), top to bottom: the conversation,
// the one notice, the status row with `Stop` beside it, and the message box; an exited terminal shows
// `exitPanel` in place of the last two rows. It is drawn OVER the terminal and makes its own room for
// the keyboard, so nothing under it changes size (I20, R8). With the keyboard open an Idle status row,
// which has nothing to act on, gives up its height.
import { useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { KeyboardAvoidingView, View } from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useKeyboardOpen } from '../screens/useKeyboardOpen'
import { useColors } from '../ui/theme'
import { ChatInput } from './ChatInput'
import { ChatNotice, useChatNotice } from './ChatNotice'
import { ChatStatusRow } from './ChatStatusRow'
import { ChatView } from './ChatView'
import { StopButton } from './StopButton'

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
  // `KeyboardAvoidingView` compares its place in its PARENT with the keyboard's place on the screen:
  // it needs to know where this layer starts.
  const layer = useRef<ComponentRef<typeof View>>(null)
  const [top, setTop] = useState(0)

  return (
    <View
      ref={layer}
      testID="chat-layer"
      onLayout={() => layer.current?.measureInWindow((_x, y) => setTop(y))}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: c.bg
      }}
    >
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top} style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          <ChatView target={target} />
          <ChatNotice notice={notice} onTerminal={onTerminal} />
          {exitPanel ?? (
            <>
              <View style={{ flexDirection: 'row' }}>
                {rowHidden ? null : (
                  <ChatStatusRow terminalId={terminalId} onTerminal={onTerminal} />
                )}
                <StopButton terminalId={terminalId} onStop={onStop} onResult={onStopResult} />
              </View>
              <ChatInput terminalId={terminalId} onTerminal={onTerminal} />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}
