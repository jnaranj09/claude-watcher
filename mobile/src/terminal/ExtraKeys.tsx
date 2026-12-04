// The strip above the keyboard (spec §9, owner pick "Terminal A"): the Deny and Allow buttons while
// a permission prompt waits, then one scrolling row of extra keys. Allow and Deny send claude's own
// keys, from `@shared/remote/keys`, each as ONE chunk. The extra keys apply a latched Ctrl or Alt
// themselves, so `onSend` gets the final chunk. A held arrow repeats the chunk it started with:
// the parent clears the latch after the first send, and every later repeat of the hold still
// carries it (holding Ctrl+← jumps word after word).
import { useRef } from 'react'
import { ScrollView, View } from 'react-native'
import { ALLOW_KEY, DENY_KEY } from '@shared/remote/keys'
import { WORDS } from '../copy'
import { Button } from '../ui/Button'
import { impactMedium } from '../ui/haptics'
import { KeyButton, type KeyRepeat } from '../ui/KeyButton'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import { applyModifiers, EXTRA_KEYS, repeatDelayMs, type ExtraKey, type Modifiers } from './keys'

export interface ApprovalStripProps {
  /** Sends one chunk to the pty. */
  onSend: (data: string) => void
  disabled?: boolean
}

export function ApprovalStrip({ onSend, disabled = false }: ApprovalStripProps): React.JSX.Element {
  const c = useColors()
  return (
    <View
      style={{ flexDirection: 'row', gap: space.sm, padding: space.sm, backgroundColor: c.surf }}
    >
      <Button
        fill
        variant="deny"
        label={WORDS.deny}
        accessibilityLabel={WORDS.denyLabel}
        disabled={disabled}
        onPress={() => {
          impactMedium()
          onSend(DENY_KEY)
        }}
        testID="deny"
      />
      <Button
        fill
        label={WORDS.allow}
        accessibilityLabel={WORDS.allowLabel}
        disabled={disabled}
        onPress={() => {
          impactMedium()
          onSend(ALLOW_KEY)
        }}
        testID="allow"
      />
    </View>
  )
}

export interface ExtraKeysProps {
  mods: Modifiers
  /** A sending key was tapped or repeated; `data` already carries the latched Ctrl or Alt. */
  onSend: (data: string) => void
  /** Ctrl or Alt was tapped. */
  onToggle: (which: 'ctrl' | 'alt') => void
  disabled?: boolean
}

export function ExtraKeys({
  mods,
  onSend,
  onToggle,
  disabled = false
}: ExtraKeysProps): React.JSX.Element {
  const c = useColors()
  // The chunk the current hold started with (set at its first tick).
  const held = useRef('')
  const press = (key: ExtraKey): void => {
    if (key.sends === null) onToggle(key.id === 'ctrl' ? 'ctrl' : 'alt')
    else onSend(applyModifiers(key.sends, mods))
  }
  const repeatOf = (key: ExtraKey): KeyRepeat | undefined => {
    const sends = key.sends
    if (!key.repeats || sends === null) return undefined
    return {
      delayMs: repeatDelayMs,
      onTick: (tick) => {
        if (tick === 0) held.current = applyModifiers(sends, mods)
        onSend(held.current)
      }
    }
  }
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, backgroundColor: c.surf }}
      contentContainerStyle={{
        gap: space.sm,
        paddingHorizontal: space.md,
        paddingVertical: space.xs
      }}
    >
      {EXTRA_KEYS.map((key) => (
        <KeyButton
          key={key.id}
          label={key.label}
          name={key.name}
          disabled={disabled}
          latched={key.id === 'ctrl' ? mods.ctrl : key.id === 'alt' ? mods.alt : false}
          onPress={() => press(key)}
          repeat={repeatOf(key)}
        />
      ))}
    </ScrollView>
  )
}
