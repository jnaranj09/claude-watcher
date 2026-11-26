// M3 tabs: one per board column, each with a count. The selected tab has the 3 dp indicator.
import { Pressable, View } from 'react-native'
import { Text } from './Text'
import { useColors } from './theme'
import { shape, size, space, touch, type ColorRoles } from './tokens'

export interface TabSpec {
  key: string
  label: string
  count: number
  /** The label colour while selected (Needs you is gold). */
  tone?: keyof ColorRoles
}

export interface TabsProps {
  tabs: TabSpec[]
  selected: string
  onSelect: (key: string) => void
}

export function Tabs({ tabs, selected, onSelect }: TabsProps): React.JSX.Element {
  const c = useColors()
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        borderBottomWidth: size.hairline,
        borderBottomColor: c.outlineVar
      }}
    >
      {tabs.map((tab) => {
        const on = tab.key === selected
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={`${tab.label}, ${tab.count}`}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(tab.key)}
            style={{
              flex: 1,
              minHeight: touch.min,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: space.sm
            }}
          >
            <Text variant="labelLarge" tone={on ? (tab.tone ?? 'on') : 'onVar'}>
              {tab.label}
            </Text>
            <View
              style={{
                minWidth: size.badge,
                height: size.badge,
                paddingHorizontal: space.sm,
                borderRadius: shape.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: tab.tone === 'needsInk' ? c.needs : c.surfHst
              }}
            >
              <Text variant="labelMedium" tone={tab.tone === 'needsInk' ? 'onNeeds' : 'on'}>
                {String(tab.count)}
              </Text>
            </View>
            {on ? (
              <View
                style={{
                  position: 'absolute',
                  left: space.lg,
                  right: space.lg,
                  bottom: 0,
                  height: size.indicator,
                  backgroundColor: tab.tone === 'needsInk' ? c.needsInk : c.primary
                }}
              />
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}
