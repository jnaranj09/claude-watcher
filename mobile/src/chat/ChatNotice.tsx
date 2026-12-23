// The Chat layer's one notice (spec 2026-12-22 "Phone", "Texts"), above the status row: the result
// that landed last, a Send's (from `useChatInputStore`) or a Stop's. A failure is a `Banner`;
// `Sent.` and the Stop's next-message line are plain polite lines. It takes at most a third of the
// layer and scrolls inside, so Send stays on screen.
import { useCallback, useEffect, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { WORDS } from '../copy'
import { Banner } from '../ui/Banner'
import { Text } from '../ui/Text'
import { space } from '../ui/tokens'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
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

const phaseOf = (terminalId: string): InputPhase | undefined =>
  useChatInputStore.getState().entries[terminalId]?.phase

/** The notice to show, and the two calls `StopButton` makes. A new Send or Stop clears the notice; each
 *  result then takes it as it lands. A Stop's line also ends when the card leaves `Working`. */
export function useChatNotice(terminalId: string): {
  notice: Notice | null
  onStop: () => void
  onStopResult: (notice: Notice) => void
} {
  const phase = useChatInputStore((s) => s.entries[terminalId]?.phase)
  /** `stop`: the Stop line in front. `hidden`: the Send phase a Stop has cleared or replaced. */
  const [over, setOver] = useState<{ stop: Notice | null; hidden?: InputPhase | undefined }>({
    stop: null
  })

  useEffect(() => {
    const offSend = useChatInputStore.subscribe((s, prev) => {
      const now = s.entries[terminalId]?.phase
      // A Send or its result; `idle` is an edit, which is neither.
      if (now === prev.entries[terminalId]?.phase || now?.kind === 'idle') return
      setOver((o) => ({ ...o, stop: null }))
    })
    const working = (s: ReturnType<typeof useBoardStore.getState>): boolean =>
      selectByTerminal(s.sessions, terminalId)?.status === 'Working'
    const offBoard = useBoardStore.subscribe((s, prev) => {
      if (working(prev) && !working(s)) setOver((o) => ({ ...o, stop: null }))
    })
    return () => {
      offSend()
      offBoard()
    }
  }, [terminalId])

  return {
    notice: over.stop ?? (phase === over.hidden ? null : sendNotice(phase)),
    onStop: useCallback(() => setOver({ stop: null, hidden: phaseOf(terminalId) }), [terminalId]),
    onStopResult: useCallback(
      (stop: Notice) => setOver({ stop, hidden: phaseOf(terminalId) }),
      [terminalId]
    )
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
