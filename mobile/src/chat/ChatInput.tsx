// The Chat message box (spec 2026-12-22 "Phone", "Texts"): `Message` and `Send`, over
// `useChatInputStore`. A text Send refuses says why under the whole row, with `Copy` and `Terminal`.
// While claude waits for an answer (`NeedsPermission`) no field is drawn (I15); the text stays in
// the store. The text is SENSITIVE: never log it.
import { useState } from 'react'
import { View } from 'react-native'
import { SendTextSchema } from '@shared/schemas/send'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useClient } from '../screens/ClientContext'
import { Button } from '../ui/Button'
import { Text } from '../ui/Text'
import { TextField } from '../ui/TextField'
import { useColors } from '../ui/theme'
import { size, space } from '../ui/tokens'
import { textProblem } from './chatInputLines'
import { useChatInputStore } from './chatInputStore'
import { CopyButton } from './CopyButton'

/** The field grows to this many rows, then scrolls. */
const MAX_ROWS = 4

export interface ChatInputProps {
  terminalId: string
  /** `Terminal` under a text Chat cannot send. */
  onTerminal: () => void
  /** The most the field may take, so that what stands under it stays above the keyboard. */
  maxFieldHeight?: number | undefined
}

function TextProblem({
  reason,
  text,
  onTerminal
}: {
  reason: string
  text: string
  onTerminal: () => void
}): React.JSX.Element {
  const [copyFailed, setCopyFailed] = useState<string | null>(null)
  // The line was about the text as it was.
  const [shown, setShown] = useState(text)
  if (shown !== text) {
    setShown(text)
    setCopyFailed(null)
  }
  return (
    <View accessibilityLiveRegion="polite" style={{ gap: space.xs }}>
      <Text variant="bodySmall" tone="error">
        {reason}
      </Text>
      {copyFailed !== null ? (
        <Text variant="bodySmall" tone="error">
          {copyFailed}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <CopyButton
          label={WORDS.copy}
          getText={() => Promise.resolve(text)}
          onFailed={setCopyFailed}
          onCopied={() => setCopyFailed(null)}
        />
        <Button label={WORDS.terminal} variant="text" onPress={onTerminal} />
      </View>
    </View>
  )
}

export function ChatInput({
  terminalId,
  onTerminal,
  maxFieldHeight
}: ChatInputProps): React.JSX.Element {
  const [rowHeight, setRowHeight] = useState<number>(size.field)
  const c = useColors()
  const client = useClient()
  const connected = useConnectionStore((s) => s.state === 'connected')
  const needsAnswer = useBoardStore(
    (s) => selectByTerminal(s.sessions, terminalId)?.status === 'NeedsPermission'
  )
  const entry = useChatInputStore((s) => s.entries[terminalId])
  const text = entry?.text ?? ''
  const sending = entry?.pending.some((m) => m.state.kind === 'sending') ?? false
  const problem = textProblem(text)

  return (
    <View
      style={{
        gap: space.sm,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        backgroundColor: c.surfLo
      }}
    >
      {needsAnswer ? (
        <Text variant="bodyMedium" tone="needsInk">
          {text === '' ? WORDS.answerClaudeFirst : WORDS.answerClaudeFirstKept}
        </Text>
      ) : (
        <>
          <View
            testID="chat-input-row"
            style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <TextField
                label={WORDS.message}
                value={text}
                maxRows={MAX_ROWS}
                {...(maxFieldHeight === undefined ? {} : { maxHeight: maxFieldHeight })}
                onOneRowHeight={setRowHeight}
                onChangeText={(typed) => useChatInputStore.getState().setText(terminalId, typed)}
              />
            </View>
            {/* Centres Send on a one-row field; on a taller one it stays by the last row. */}
            <View testID="chat-send-box" style={{ height: rowHeight, justifyContent: 'center' }}>
              <Button
                label={WORDS.send}
                busy={sending}
                disabled={!connected || !SendTextSchema.safeParse(text).success}
                onPress={() => void useChatInputStore.getState().send(terminalId, client)}
              />
            </View>
          </View>
          {problem !== null ? (
            <TextProblem
              reason={problem === 'too_long' ? WORDS.tooLongForChat : WORDS.sendInTerminal}
              text={text}
              onTerminal={onTerminal}
            />
          ) : null}
        </>
      )}
    </View>
  )
}
