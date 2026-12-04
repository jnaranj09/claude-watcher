// A determinate M3 linear progress bar: a `primary` fill over an `outlineVar` track. Nothing to
// press; TalkBack reads it as a progress bar with its value (`label` names what is running).
import { View } from 'react-native'
import { useColors } from './theme'
import { shape, size } from './tokens'

export interface ProgressBarProps {
  /** Done so far, 0..1 (clamped). */
  value: number
  label: string
}

export function ProgressBar({ value, label }: ProgressBarProps): React.JSX.Element {
  const c = useColors()
  const done = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0))
  const percent = Math.round(done * 100)
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{
        height: size.progressBar,
        borderRadius: shape.full,
        overflow: 'hidden',
        backgroundColor: c.outlineVar
      }}
    >
      <View style={{ width: `${percent}%`, height: '100%', backgroundColor: c.primary }} />
    </View>
  )
}
