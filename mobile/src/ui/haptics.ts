// The three haptics the phone fires (phone-motion D6): the pull armed (Light), Allow/Deny (Medium)
// and a launch that succeeded (Success). Fire and forget: a missing vibrator never blocks or fails
// the action; it logs a code only.
import * as Haptics from 'expo-haptics'

function failed(): void {
  console.warn('[claude-watcher][haptics] code=haptics_failed')
}

/** The pull passed its arm point: the release will resync. */
export function pullArmed(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(failed)
}

/** Allow or Deny was pressed. */
export function impactMedium(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(failed)
}

/** A launch succeeded. */
export function notifySuccess(): void {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(failed)
}
