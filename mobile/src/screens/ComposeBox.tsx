// The compose box (mockup D, owner pick): drawn above the extra keys only while something is
// pending for this terminal: an attachment (uploading, uploaded or failed) and the owner's words.
// Each attachment shows its name, then `Uploading…` beside a progress bar and `12 of 20 MB` while
// it runs, `Uploaded.` after, or its one failure line. The lock line says the path waits here. Send
// types the message, then Enter, as two input frames through the RAW send (never through a latched
// Ctrl or Alt), then empties the box. A refused message keeps the box and its items (the
// connection notice says why) and is not followed by Enter; once the message is accepted the box
// empties even if its Enter is refused, so a second Send never types it twice. Send waits for
// every upload, and is disabled while a menu is open in the terminal (`NeedsPermission`, an
// `AskUserQuestion` included), with `Answer Claude first.`. The ✕ empties the box; the uploaded
// files stay on the desktop.
import { View } from 'react-native'
import { WORDS } from '../copy'
import closePng from '../../assets/icons/close.png'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { ProgressBar } from '../ui/ProgressBar'
import { Text } from '../ui/Text'
import { TextField } from '../ui/TextField'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import {
  boxOf,
  canSend,
  composeFor,
  failureLine,
  isEmpty,
  message,
  progressText,
  useComposeStore,
  type ComposeItem
} from './composeModel'

export interface ComposeBoxProps {
  terminalId: string
  /** A menu is open in the terminal (`NeedsPermission`): Send waits, with the hint. */
  blocked: boolean
  /** No input reaches the terminal (not connected, or exited). */
  disabled: boolean
  /** The RAW send: one input frame, untouched by a latched modifier. false when it was not sent. */
  onSend: (data: string) => boolean
}

function Attachment({ item }: { item: ComposeItem }): React.JSX.Element {
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="titleSmall" numberOfLines={1}>
            {item.name}
          </Text>
        </View>
        {item.state === 'uploading' ? (
          <Text variant="labelMedium" tone="onVar">
            {progressText(item.sent, item.total)}
          </Text>
        ) : null}
      </View>
      {item.state === 'uploading' ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <Text variant="bodySmall" tone="onVar">
            {WORDS.uploading}
          </Text>
          <View style={{ flex: 1 }}>
            <ProgressBar
              value={item.total > 0 ? item.sent / item.total : 0}
              label={`${item.name}, ${WORDS.uploading}`}
            />
          </View>
        </View>
      ) : item.state === 'done' ? (
        <Text variant="bodySmall" tone="onVar">
          {WORDS.uploaded}
        </Text>
      ) : (
        <Banner tone="error" lines={[failureLine(item.code ?? 'internal')]} />
      )}
    </View>
  )
}

export function ComposeBox({
  terminalId,
  blocked,
  disabled,
  onSend
}: ComposeBoxProps): React.JSX.Element | null {
  const c = useColors()
  const box = useComposeStore((s) => boxOf(s.boxes, terminalId))
  if (isEmpty(box)) return null

  const send = (): void => {
    if (!onSend(message(box))) return
    composeFor(terminalId).clear()
    onSend('\r')
  }

  return (
    <View
      testID="compose-box"
      style={{ gap: space.sm, padding: space.md, backgroundColor: c.surfLo }}
    >
      {box.items.map((item) => (
        <Attachment key={item.id} item={item} />
      ))}
      <Text variant="bodySmall" tone="onVar">
        {WORDS.pathStaysHere}
      </Text>
      {blocked ? (
        <Text variant="bodySmall" tone="needsInk">
          {WORDS.answerClaudeFirst}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <TextField
            label={WORDS.message}
            value={box.text}
            onChangeText={(text) => composeFor(terminalId).setText(text)}
          />
        </View>
        <Button
          label={WORDS.send}
          disabled={disabled || blocked || !canSend(box)}
          onPress={send}
          testID="compose-send"
        />
        <IconButton
          icon={closePng}
          label={WORDS.cancel}
          onPress={() => composeFor(terminalId).clear()}
        />
      </View>
    </View>
  )
}
