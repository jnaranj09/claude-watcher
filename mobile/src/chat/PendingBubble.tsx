// A sent message the conversation does not show yet (spec 2026-12-23 "Phone", "Experience"): the
// prompt bubble's shape with an outline and no fill, its state under it. A tap on an editable one
// puts the text back into the box. `Try again` is a sibling of the bubble, never inside it, so
// TalkBack reaches both. The text is SENSITIVE: never log it.
import { Pressable, View } from 'react-native'
import { WORDS } from '../copy'
import { Text } from '../ui/Text'
import { useColors, withAlpha } from '../ui/theme'
import { shape, size, space, stateLayer, touch, type } from '../ui/tokens'
import { sendReason } from './chatInputLines'
import { canRetry } from './chatInputStore'
import type { PendingLabel, TailBubble } from './chatTail'

const LABELS: Record<Exclude<PendingLabel, null>, string> = {
  sending: WORDS.sendingMessage,
  queued: WORDS.queued,
  notSent: WORDS.notSent,
  mayHaveArrived: WORDS.mayHaveArrived
}

export interface PendingBubbleProps {
  bubble: TailBubble
  /** The exit panel stands in place of the box: nothing can be sent or taken back. */
  exited: boolean
  onRetry: (id: number) => void
  onTakeBack: (id: number) => void
}

function Message({ bubble, onTakeBack }: Pick<PendingBubbleProps, 'bubble' | 'onTakeBack'>) {
  const c = useColors()
  const { message, editable } = bubble
  const look = {
    minWidth: touch.min,
    minHeight: touch.min,
    borderRadius: shape.lg,
    borderWidth: size.hairline,
    borderColor: c.outlineVar,
    paddingHorizontal: space.lg,
    paddingVertical: space.md
  }
  const text = (
    <Text variant="chatBody" tone="onVar" selectable={!editable} hug>
      {message.text}
    </Text>
  )
  if (!editable) {
    return (
      <View testID="chat-pending" style={look}>
        {text}
      </View>
    )
  }
  return (
    <Pressable
      testID="chat-pending"
      accessibilityRole="button"
      accessibilityHint={WORDS.tapToEdit}
      onPress={() => onTakeBack(message.id)}
      style={({ pressed }) => ({
        ...look,
        backgroundColor: pressed ? withAlpha(c.onVar, stateLayer.pressed) : 'transparent'
      })}
    >
      {text}
    </Pressable>
  )
}

function TryAgain({ enabled, onPress }: { enabled: boolean; onPress: () => void }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={WORDS.tryAgain}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      // With the drawn height this is the 48 dp target; the list has that room below.
      hitSlop={{ bottom: space.lg }}
      style={({ pressed }) => ({
        minHeight: size.compact,
        minWidth: touch.min,
        paddingLeft: space.md,
        justifyContent: 'center',
        borderRadius: shape.sm,
        backgroundColor: pressed ? withAlpha(c.on, stateLayer.pressed) : 'transparent',
        opacity: enabled ? 1 : stateLayer.disabled
      })}
    >
      <Text variant="labelLarge">{WORDS.tryAgain}</Text>
    </Pressable>
  )
}

export function PendingBubble({
  bubble,
  exited,
  onRetry,
  onTakeBack
}: PendingBubbleProps): React.JSX.Element {
  const { message, label, editable, retryable } = bubble
  const { state } = message
  const retry = !exited && canRetry(state)
  const reason = state.kind === 'refused' ? sendReason(state.code) : null
  // The hint is written out only where no `Try again` offers another way on.
  const hint = editable && !retry && (label === 'notSent' || label === 'mayHaveArrived')
  return (
    <View style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '85%' }}>
      <Message bubble={bubble} onTakeBack={onTakeBack} />
      {/* Always there, so that TalkBack hears a change of state. */}
      <View accessibilityLiveRegion="polite" style={{ alignItems: 'flex-end' }}>
        {/* A line's room is held with no label, so the list does not jump when one comes. */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: type.bodySmall.lineHeight,
            marginTop: retry ? space.sm : space.xs
          }}
        >
          {label === null ? null : (
            <Text
              variant="bodySmall"
              tone={label === 'notSent' ? 'error' : 'onVar'}
              align="right"
              hug
            >
              {LABELS[label]}
            </Text>
          )}
          {retry ? <TryAgain enabled={retryable} onPress={() => onRetry(message.id)} /> : null}
        </View>
        {/* The line stands on the lower part of `Try again`'s target: a touch goes through it. */}
        {reason === null ? null : (
          <View pointerEvents="none">
            <Text variant="bodySmall" tone="onVar" align="right" hug>
              {reason}
            </Text>
          </View>
        )}
        {hint ? (
          <Text variant="bodySmall" tone="onVar" align="right" hug>
            {WORDS.tapToEdit}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
