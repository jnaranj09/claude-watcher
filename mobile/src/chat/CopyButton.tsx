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
// pressed state layer. With an `icon` it is a message toolbar's tool instead (owner 2026-12-17, the
// Claude app's row under an answer): the icon before the label, both `onVar`, `size.compact` high with
// `hitSlop` up to 48 dp.
import * as Clipboard from 'expo-clipboard'
import { useEffect, useRef, useState } from 'react'
import { Image, Pressable, type ImageSourcePropType } from 'react-native'
import { WORDS } from '../copy'
import { RpcError } from '../connection/rpc'
import { Text } from '../ui/Text'
import { useColors, withAlpha } from '../ui/theme'
import { shape, size, space, stateLayer, touch } from '../ui/tokens'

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
  /** Draws the toolbar look: this icon before the label. */
  icon?: ImageSourcePropType | undefined
  testID?: string
}

/** Grows a toolbar tool to the 48 dp touch floor, above and below. */
const SLOP = (touch.min - size.compact) / 2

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
  icon,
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
  const tone = icon !== undefined ? 'onVar' : 'primary'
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
      hitSlop={
        icon !== undefined
          ? { top: SLOP, bottom: SLOP, left: space.none, right: space.none }
          : undefined
      }
      style={({ pressed }) => ({
        ...(icon !== undefined
          ? { height: size.compact, paddingHorizontal: space.sm, gap: space.xs }
          : { minHeight: touch.min, paddingHorizontal: space.md }),
        minWidth: touch.min,
        flexDirection: 'row',
        borderRadius: shape.sm,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? withAlpha(c[tone], stateLayer.pressed) : 'transparent',
        opacity: busy ? stateLayer.disabled : 1
      })}
    >
      {icon !== undefined ? (
        <Image
          source={icon}
          accessibilityIgnoresInvertColors
          style={{ width: size.statusMark, height: size.statusMark, tintColor: c[tone] }}
        />
      ) : null}
      <Text variant={icon !== undefined ? 'labelMedium' : 'labelLarge'} tone={tone}>
        {phase === 'copied' ? WORDS.copiedCheck : WORDS.copy}
      </Text>
    </Pressable>
  )
}
