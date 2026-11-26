// The states where nothing works until the phone acts: this device was removed (pair again), or the
// app is older than the desktop (update). Full screen, in the Copy table's words.
import { View } from 'react-native'
import { WORDS } from '../copy'
import type { ConnectionState } from '../connection/state'
import { Button } from '../ui/Button'
import { Text } from '../ui/Text'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'

export interface StateScreenProps {
  state: Extract<ConnectionState, 'revoked' | 'versionMismatch'>
  /** `revoked`: start pairing again. */
  onPairAgain: () => void
}

export function StateScreen({ state, onPairAgain }: StateScreenProps): React.JSX.Element {
  const c = useColors()
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar title={WORDS.sessions} />
      <View style={{ flex: 1, justifyContent: 'center', padding: space.xxl, gap: space.xl }}>
        <Text variant="titleLarge" accessibilityRole="alert">
          {state === 'revoked' ? WORDS.revoked : WORDS.versionMismatch}
        </Text>
        {state === 'revoked' ? <Button label={WORDS.scanTheCode} onPress={onPairAgain} /> : null}
      </View>
    </View>
  )
}
