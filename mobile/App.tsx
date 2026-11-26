// Placeholder shell for the foundation (step 8b): it shows the connection state as text. The
// screens, the terminal view and the design system are step 8c.
import Constants from 'expo-constants'
import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { createRemoteNative } from './modules/remote-service'
import { createClient } from './src/connection/client'
import { useConnectionStore } from './src/connection/state'
import { loadPairing } from './src/connection/tokenStore'

// One source: app.json (`expo.version`), which `expo prebuild` copies into the APK.
const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0'

export function App(): React.JSX.Element {
  const state = useConnectionStore((s) => s.state)

  useEffect(() => {
    const client = createClient({ native: createRemoteNative(), appVersion: APP_VERSION })
    void loadPairing().then((pairing) => {
      if (pairing === null) client.disconnect()
      else client.connect(pairing)
    })
    return () => client.dispose()
  }, [])

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Text accessibilityRole="header">{state}</Text>
    </View>
  )
}
