// The Chat layer's one notice (spec 2026-12-23 "Phone"), above the message box: what a Stop says.
// A failure is a `Banner`; the Stop's next-message line is a plain polite line. It takes at most a
// third of the layer and scrolls inside, so Send stays on screen. A sent message says its own state
// under its bubble.
import { useCallback, useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { Banner } from '../ui/Banner'
import { Text } from '../ui/Text'
import { space } from '../ui/tokens'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'

export type Notice = { kind: 'failed'; line: string } | { kind: 'plain'; text: string }

/** The notice to show, and the two calls `StopButton` makes. A new Stop clears the notice; its
 *  result then takes it as it lands. A Stop's line also ends when the card leaves `Working`. */
export function useChatNotice(terminalId: string): {
  notice: Notice | null
  onStop: () => void
  onStopResult: (notice: Notice) => void
} {
  const [stop, setStop] = useState<Notice | null>(null)

  useEffect(() => {
    const working = (s: ReturnType<typeof useBoardStore.getState>): boolean =>
      selectByTerminal(s.sessions, terminalId)?.status === 'Working'
    return useBoardStore.subscribe((s, prev) => {
      if (working(prev) && !working(s)) setStop(null)
    })
  }, [terminalId])

  return { notice: stop, onStop: useCallback(() => setStop(null), []), onStopResult: setStop }
}

export function ChatNotice({ notice }: { notice: Notice | null }): React.JSX.Element {
  return (
    <ScrollView
      testID="chat-notice"
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, maxHeight: '33%' }}
    >
      {notice?.kind === 'failed' ? <Banner tone="error" lines={[notice.line]} /> : null}
      {notice?.kind === 'plain' ? (
        <View style={{ paddingHorizontal: space.lg, paddingVertical: space.sm }}>
          <Text variant="bodySmall" tone="onVar" accessibilityLiveRegion="polite">
            {notice.text}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  )
}
