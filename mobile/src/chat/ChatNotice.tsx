// The Chat layer's one notice (spec 2026-12-22 "Phone", "Texts"), above the status row: the newest of
// the last Send's result (from `useChatInputStore`) and the last Stop's. A failure is a `Banner`;
// `Sent.` and the Stop's next-message line are plain polite lines. It takes at most a third of the
// layer and scrolls inside, so Send stays on screen.
import { useCallback, useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { WORDS } from '../copy'
import { Banner } from '../ui/Banner'
import { Text } from '../ui/Text'
import { space } from '../ui/tokens'
import { sendLine, type Line } from './chatInputLines'
import { useChatInputStore, type InputPhase } from './chatInputStore'

export type Notice = { kind: 'failed'; line: Line } | { kind: 'plain'; text: string }

function sendNotice(phase: InputPhase | undefined): Notice | null {
  switch (phase?.kind) {
    case 'refused':
      return { kind: 'failed', line: sendLine(phase.code) }
    case 'unknown':
      return { kind: 'failed', line: sendLine('rpc_timeout') }
    case 'sent':
      return { kind: 'plain', text: phase.working ? WORDS.sentReadsNext : WORDS.sent }
    case 'idle':
    case 'sending':
    case undefined:
      return null
  }
}

/** The notice to show, and the two calls `StopButton` makes. A Stop's result stands in front of the
 *  Send's until the next Send starts, which also drops the result of a Stop still unanswered. */
export function useChatNotice(terminalId: string): {
  notice: Notice | null
  onStop: () => void
  onStopResult: (notice: Notice) => void
} {
  const phase = useChatInputStore((s) => s.entries[terminalId]?.phase)
  /** The last Stop tap no Send has followed; its `notice` is null until it has something to say. */
  const [stop, setStop] = useState<{ notice: Notice | null } | null>(null)

  useEffect(
    () =>
      useChatInputStore.subscribe((s, prev) => {
        const now = s.entries[terminalId]?.phase
        if (now?.kind === 'sending' && now !== prev.entries[terminalId]?.phase) setStop(null)
      }),
    [terminalId]
  )

  return {
    notice: stop?.notice ?? sendNotice(phase),
    onStop: useCallback(() => setStop({ notice: null }), []),
    onStopResult: useCallback((notice: Notice) => setStop((s) => (s === null ? s : { notice })), [])
  }
}

export interface ChatNoticeProps {
  notice: Notice | null
  /** `Terminal` on a failure whose answer is in Terminal. */
  onTerminal: () => void
}

export function ChatNotice({ notice, onTerminal }: ChatNoticeProps): React.JSX.Element {
  return (
    <ScrollView
      testID="chat-notice"
      keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, maxHeight: '33%' }}
    >
      {notice?.kind === 'failed' ? (
        <Banner
          tone="error"
          lines={[notice.line.line]}
          {...(notice.line.terminal ? { actionLabel: WORDS.terminal, onAction: onTerminal } : {})}
        />
      ) : null}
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
