// A session's status as a ring in its colour. Needs you is an open gold ring (owner change, D11,
// 2026-12-04; it was a disk with `!`), so it and Working are both open rings that differ by colour
// only; Idle is a ring with a bar.
import { View } from 'react-native'
import { useColors } from './theme'
import { shape, size } from './tokens'

export type Status = 'needs' | 'working' | 'idle'

// The ring is `needsInk`, not `needs`: on the light ground gold (1.6:1) fails the 3:1 line for icons,
// and `needsInk` is the same gold in the dark set (`contrast.test.ts`).
export function StatusMark({ status }: { status: Status }): React.JSX.Element {
  const c = useColors()
  const box = {
    width: size.statusMark,
    height: size.statusMark,
    borderRadius: shape.full,
    alignItems: 'center' as const,
    justifyContent: 'center' as const
  }
  // Decorative: every row and card names its status in words for TalkBack.
  const hidden = { importantForAccessibility: 'no-hide-descendants' as const }
  switch (status) {
    case 'needs':
      return (
        <View
          {...hidden}
          style={[box, { borderWidth: size.outlineFocus, borderColor: c.needsInk }]}
        />
      )
    case 'working':
      return (
        <View
          {...hidden}
          style={[box, { borderWidth: size.outlineFocus, borderColor: c.working }]}
        />
      )
    case 'idle':
      return (
        <View {...hidden} style={[box, { borderWidth: size.outlineFocus, borderColor: c.idle }]}>
          <View
            style={{
              width: size.idleBar,
              height: size.outlineFocus,
              backgroundColor: c.idle
            }}
          />
        </View>
      )
  }
}
