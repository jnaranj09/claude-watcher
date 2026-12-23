// The Chat message box (spec 2026-12-23 "Phone", "Texts"): the box with `Stop` and `Send`, over
// `useChatInputStore`. A text Send refuses says why under the box, with `Copy`. While claude waits
// for an answer (`NeedsPermission`) the box takes no typing (I15); the text stays in the store. The
// box stays mounted across states, so that the keyboard and the cursor stay. The text is
// SENSITIVE: never log it.
import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import sendPng from '../../assets/icons/send.png'
import { SendTextSchema } from '@shared/schemas/send'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useClient } from '../screens/ClientContext'
import { ActionButton } from '../ui/ActionButton'
import { MessageBox } from '../ui/MessageBox'
import { Text } from '../ui/Text'
import { space } from '../ui/tokens'
import { textProblem } from './chatInputLines'
import { useChatInputStore } from './chatInputStore'
import { CopyButton } from './CopyButton'

/** The text grows to this many rows, then scrolls. */
const MAX_ROWS = 6

export interface ChatInputProps {
  terminalId: string
  /** The `StopButton`, left of Send; it stays mounted while the box says its note. */
  stop: ReactNode
  /** The most the text may take, so that what stands under it stays above the keyboard. */
  maxTextHeight?: number | undefined
}

function TextProblem({ reason, text }: { reason: string; text: string }): React.JSX.Element {
  const [copyFailed, setCopyFailed] = useState<string | null>(null)
  // The line was about the text as it was.
  const [shown, setShown] = useState(text)
  if (shown !== text) {
    setShown(text)
    setCopyFailed(null)
  }
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: space.xs, paddingHorizontal: space.xs }}>
      <Text variant="bodySmall" tone="error">
        {reason}
      </Text>
      {copyFailed !== null ? (
        <Text variant="bodySmall" tone="error">
          {copyFailed}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row' }}>
        <CopyButton
          label={WORDS.copy}
          getText={() => Promise.resolve(text)}
          onFailed={setCopyFailed}
          onCopied={() => setCopyFailed(null)}
        />
      </View>
    </View>
  )
}

export function ChatInput({ terminalId, stop, maxTextHeight }: ChatInputProps): React.JSX.Element {
  const client = useClient()
  const connected = useConnectionStore((s) => s.state === 'connected')
  const needsAnswer = useBoardStore(
    (s) => selectByTerminal(s.sessions, terminalId)?.status === 'NeedsPermission'
  )
  const entry = useChatInputStore((s) => s.entries[terminalId])
  const text = entry?.text ?? ''
  const sending = entry?.pending.some((m) => m.state.kind === 'sending') ?? false
  const problem = needsAnswer ? null : textProblem(text)
  const waitLine = text === '' ? WORDS.answerClaudeFirst : WORDS.answerClaudeFirstKept

  return (
    <View style={{ gap: space.sm, paddingHorizontal: space.md, paddingBottom: space.md }}>
      <MessageBox
        testID="chat-box"
        label={WORDS.message}
        value={text}
        maxRows={MAX_ROWS}
        maxTextHeight={maxTextHeight}
        note={needsAnswer ? { text: waitLine, tone: 'needsInk' } : undefined}
        onChangeText={(typed) => useChatInputStore.getState().setText(terminalId, typed)}
        actions={
          <>
            {stop}
            <ActionButton
              icon={sendPng}
              label={WORDS.send}
              busy={sending}
              disabled={!connected || needsAnswer || !SendTextSchema.safeParse(text).success}
              onPress={() => void useChatInputStore.getState().send(terminalId, client)}
            />
          </>
        }
      />
      {problem !== null ? (
        <TextProblem
          reason={problem === 'too_long' ? WORDS.tooLongForChat : WORDS.sendInTerminal}
          text={text}
        />
      ) : null}
    </View>
  )
}
