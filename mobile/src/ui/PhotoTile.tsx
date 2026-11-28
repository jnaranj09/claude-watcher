// A recent photo in the attach sheet: a 72 dp square thumbnail that toggles its selection. Selected
// shows a `primary` ring and a check, so the state is told by shape as well as colour. `label` is
// the TalkBack name (the photo's file name); TalkBack also reads it as checked or not.
import { Image, Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors, withAlpha } from './theme'
import { shape, size, space, stateLayer } from './tokens'

export interface PhotoTileProps {
  uri: string
  label: string
  selected: boolean
  onPress: () => void
}

export function PhotoTile({ uri, label, selected, onPress }: PhotoTileProps): React.JSX.Element {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size.photoTile,
        height: size.photoTile,
        borderRadius: shape.sm,
        overflow: 'hidden',
        borderWidth: selected ? size.outlineFocus : 0,
        borderColor: c.primary,
        backgroundColor: pressed ? withAlpha(c.on, stateLayer.pressed) : c.surfHi
      })}
    >
      <Image
        source={{ uri }}
        accessible={false}
        importantForAccessibility="no"
        style={{ width: '100%', height: '100%' }}
      />
      {selected ? (
        <View
          importantForAccessibility="no"
          style={{
            position: 'absolute',
            top: space.xs,
            right: space.xs,
            width: size.badge,
            height: size.badge,
            borderRadius: shape.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: c.primary
          }}
        >
          <Text variant="labelSmall" tone="onPrimary">
            ✓
          </Text>
        </View>
      ) : null}
    </Pressable>
  )
}
