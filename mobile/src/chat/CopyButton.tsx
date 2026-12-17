// Copy on one chat message or code block (spec 2026-12-16 "Phone" Copy, machine M3; I1, I14).
// `getText` returns the text to copy byte for byte: a string held on the phone, or a promise (a cut
// message's `chat.item`). The button is busy, and takes no press, from the tap until the copy ends.
// After a copy the label is `✓ Copied` (TalkBack: `Copied`) for `COPIED_MS`, then `Copy`; no
// haptic (D46). A refusal, a timeout or a clipboard failure hands
// its one line to `onFailed` (the view's Banner) and the button goes back to `Copy`. Once the
// button is gone (its item left the list), a late answer is dropped: nothing is copied or shown.
//
// Not the `Button` primitive: it wraps its `Pressable` in a Reanimated view for the press scale,
// and a chat item draws with `View`, `Text`, `ScrollView` and `Pressable` only (I13,
// `ChatBlocks.test.tsx`). The look is `Button`'s `text` variant: 48 dp, `primary` label, the M3
// pressed state layer.
import * as Clipboard from 'expo-clipboard'
import { useEffect, useRef, useState } from 'react'
import { Pressable } from 'react-native'
import { WORDS } from '../copy'
import { RpcError } from '../connection/rpc'
import { Text } from '../ui/Text'
import { useColors, withAlpha } from '../ui/theme'
import { shape, space, stateLayer, touch } from '../ui/tokens'

/** How long `✓ Copied` stays (spec M3: 2 s). */
export const COPIED_MS = 2000

export interface CopyButtonProps {
  getText: () => string | Promise<string>
  /** The TalkBack name while it offers a copy; after a copy it is `Copied`, as the label says. */
  label: string
  /** The line to show for a failed copy (`Too long to copy from the phone.` or `Could not copy.`). */
  onFailed: (line: string) => void
  /** A copy succeeded (the view drops an older failure line). */
  onCopied?: (() => void) | undefined
  testID?: string
}

/** M3's Fetching, held for a held-text copy too (the clipboard write is async). */
type Phase = 'idle' | 'copying' | 'copied'

/** The line for a failed copy: `too_large` has its own, everything else is `Could not copy.`. */
function failureLine(error: unknown): string {
  return error instanceof RpcError && error.code === 'too_large'
    ? WORDS.copyTooLarge
    : WORDS.couldNotCopy
}

export function CopyButton({
  getText,
  label,
  onFailed,
  onCopied,
  testID
}: CopyButtonProps): React.JSX.Element {
  const c = useColors()
  const [phase, setPhase] = useState<Phase>('idle')
  const alive = useRef(true)
  /** A copy runs: a second tap before the first re-render must not start another. */
  const running = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    if (phase !== 'copied') return
    const timer = setTimeout(() => setPhase('idle'), COPIED_MS)
    return () => clearTimeout(timer)
  }, [phase])

  const copy = async (): Promise<void> => {
    running.current = true
    setPhase('copying')
    try {
      const text = await getText()
      if (!alive.current) return
      if (!(await Clipboard.setStringAsync(text))) throw new Error('copy_refused')
      if (!alive.current) return
      setPhase('copied')
      onCopied?.()
    } catch (error) {
      if (!alive.current) return
      // The code only: the error may carry nothing else worth logging, and never the text.
      console.warn(
        `[claude-watcher][chat] code=chat_copy_failed reason=${error instanceof RpcError ? error.code : 'clipboard'}`
      )
      setPhase('idle')
      onFailed(failureLine(error))
    } finally {
      running.current = false
    }
  }

  const busy = phase === 'copying'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={phase === 'copied' ? WORDS.copied : label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={() => {
        if (phase === 'idle' && !running.current) void copy()
      }}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: touch.min,
        minWidth: touch.min,
        paddingHorizontal: space.md,
        borderRadius: shape.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? withAlpha(c.primary, stateLayer.pressed) : 'transparent',
        opacity: busy ? stateLayer.disabled : 1
      })}
    >
      <Text variant="labelLarge" tone="primary">
        {phase === 'copied' ? WORDS.copiedCheck : WORDS.copy}
      </Text>
    </Pressable>
  )
}
