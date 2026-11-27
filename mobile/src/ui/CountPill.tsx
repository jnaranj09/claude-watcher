// A count of one status: the status shape (`StatusMark`) and the number. The workspace sheet's rows
// show one per status, in the list's order (Needs you, Working, Idle), like the desktop's switcher
// rows. Decorative: the row's TalkBack name says the counts in words.
import { View } from 'react-native'
import { StatusMark, type Status } from './StatusMark'
import { Text } from './Text'
import { space } from './tokens'

export function CountPill({ status, count }: { status: Status; count: number }): React.JSX.Element {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}
    >
      <StatusMark status={status} />
      <Text variant="labelLarge" tone="on">
        {String(count)}
      </Text>
    </View>
  )
}
