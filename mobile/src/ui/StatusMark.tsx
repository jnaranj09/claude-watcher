// A session's status by SHAPE as well as colour (owner pick, 2026-11-26): Needs you is a filled disk
// with `!`, Working an open ring, Idle a hollow ring with a bar. `unknown` (the desktop is not
// answering, so the status may be stale) is a dashed ring: never shown as live.
import { View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size } from './tokens'

export type Status = 'needs' | 'working' | 'idle' | 'unknown'

// The disk is `needsInk`, not `needs`: on the light ground gold (1.6:1) fails the 3:1 line for icons,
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
        <View {...hidden} style={[box, { backgroundColor: c.needsInk }]}>
          <Text variant="labelMedium" tone="bg">
            !
          </Text>
        </View>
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
    case 'unknown':
      return (
        <View
          {...hidden}
          style={[
            box,
            { borderWidth: size.outlineFocus, borderStyle: 'dashed', borderColor: c.idle }
          ]}
        />
      )
  }
}
