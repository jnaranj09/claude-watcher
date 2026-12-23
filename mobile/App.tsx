// The phone app's root: one connection client for every screen, the board wired to it, and the
// screen the connection state and the route pick (pairing, the removed/update screens, the session
// list, a terminal, Past sessions, the share screen), each in a keyed `Animated.View` that slides or
// fades it in (`screens/transition.ts`). The socket itself lives in native code
// (`modules/remote-service`).
import Constants from 'expo-constants'
import { useEffect, useState } from 'react'
import { AppState, Linking, StatusBar, useColorScheme } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated from 'react-native-reanimated'
import {
  createFilesNative,
  createRemoteNative,
  requestNotificationPermission
} from './modules/remote-service'
import { createClient } from './src/connection/client'
import { releasePickedCopy } from './src/connection/files'
import { loadSaved, savedDisk, writeSaved } from './src/connection/savedFiles'
import { useConnectionStore } from './src/connection/state'
import { clearPairing, loadPairing } from './src/connection/tokenStore'
import { bindActivity } from './src/chat/activityStore'
import { bindChat } from './src/chat/chatBinding'
import { bindBoard } from './src/screens/boardBinding'
import { ClientProvider } from './src/screens/ClientContext'
import { setCopyReleaser } from './src/screens/composeModel'
import { hydrateSaved, persistSaved, setFilesNative } from './src/screens/offersStore'
import { PastChatScreen } from './src/chat/PastChatScreen'
import { PairingScreen } from './src/screens/PairingScreen'
import { PastSessionsScreen } from './src/screens/PastSessionsScreen'
import { SessionListScreen } from './src/screens/SessionListScreen'
import { ShareScreen } from './src/screens/ShareScreen'
import { takeShares, watchShareRoute } from './src/screens/shareFlow'
import { StateScreen } from './src/screens/StateScreen'
import { TerminalScreen } from './src/screens/TerminalScreen'
import { screenEntering, screenExiting, screenKey, slideDirection } from './src/screens/transition'
import { connectionView } from './src/screens/connectionNotice'
import { parseTerminalLink, useNavStore } from './src/screens/navStore'
import { SafeAreaProvider } from './src/ui/insets'
import { useColors } from './src/ui/theme'

// One source: app.json (`expo.version`), which `expo prebuild` copies into the APK.
const APP_VERSION = Constants.expoConfig?.version ?? '0.0.0'

export function App(): React.JSX.Element {
  const [client] = useState(() =>
    createClient({ native: createRemoteNative(), appVersion: APP_VERSION })
  )
  const colors = useColors()
  const scheme = useColorScheme()
  const state = useConnectionStore((s) => s.state)
  const updateApp = useConnectionStore((s) => s.updateApp)
  const route = useNavStore((s) => s.route)
  const page = connectionView(state, null, null, updateApp)

  useEffect(() => {
    // The Files sheet's save to Downloads and Open, the share intent, and the clean-up of each
    // uploaded file's cache copy (one native module for the app's life).
    const filesNative = createFilesNative()
    setFilesNative(filesNative)
    // The files saved before this start come back first; only then is each change written, so an
    // early change never overwrites the record before it was read.
    let stopPersist = (): void => undefined
    let disposed = false
    const disk = savedDisk()
    if (disk !== null) {
      void loadSaved(disk).then((record) => {
        if (disposed) return
        hydrateSaved(record)
        stopPersist = persistSaved((r) => void writeSaved(disk, r))
      })
    }
    setCopyReleaser((uri) => void releasePickedCopy(uri, filesNative))
    const unwatchShare = watchShareRoute()
    // A file another app shared: on start, and below each time the app is back in the foreground.
    void takeShares(filesNative)
    const unbind = bindBoard(client)
    const unbindChat = bindChat(client)
    const unbindActivity = bindActivity(client)
    void loadPairing().then((pairing) => {
      if (pairing === null) client.disconnect()
      else {
        client.connect(pairing)
        void requestNotificationPermission()
      }
    })
    // Back in the foreground: native reconnects at once when it has a socket; `resume` also starts
    // it again after a refused foreground service (step 8b review).
    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return
      client.resume()
      void takeShares(filesNative)
    })
    // An alert's tap: `claudewatcher://terminal/<terminalId>`.
    const openLink = (url: string | null | undefined): void => {
      const terminalId = url == null ? null : parseTerminalLink(url)
      if (terminalId !== null) useNavStore.getState().open(terminalId)
    }
    void Linking.getInitialURL().then(openLink)
    const link = Linking.addEventListener('url', ({ url }) => openLink(url))
    return () => {
      disposed = true
      stopPersist()
      unbind()
      unbindChat()
      unbindActivity()
      unwatchShare()
      appState.remove()
      link.remove()
      client.dispose()
    }
  }, [client])

  // A removed device can never connect again: forget the token, so the next start shows pairing.
  useEffect(() => {
    if (state === 'revoked') void clearPairing()
  }, [state])

  let screen: React.JSX.Element
  if (state === 'notPaired') screen = <PairingScreen />
  else if (page.kind === 'page')
    screen = <StateScreen view={page} onPairAgain={() => client.disconnect()} />
  else if (route.name === 'terminal')
    screen = <TerminalScreen key={route.terminalId} terminalId={route.terminalId} />
  else if (route.name === 'share') screen = <ShareScreen files={route.files} />
  else if (route.name === 'past') screen = <PastSessionsScreen />
  else if (route.name === 'pastChat')
    screen = <PastChatScreen id={route.id} title={route.title} endedAt={route.endedAt} />
  else screen = <SessionListScreen />

  // Each screen is one keyed `Animated.View` (D7). The first screen does not animate in; a later one
  // comes in by the direction from the screen before it.
  const key = screenKey(state, page, route)
  const [seen, setSeen] = useState({ key, prev: key })
  if (seen.key !== key) setSeen({ key, prev: seen.key })
  const enter =
    seen.prev === key ? {} : { entering: screenEntering(slideDirection(seen.prev, key)) }

  return (
    <SafeAreaProvider>
      <ClientProvider value={client}>
        <StatusBar barStyle={scheme === 'light' ? 'dark-content' : 'light-content'} />
        <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
          <Animated.View key={key} style={{ flex: 1 }} {...enter} exiting={screenExiting}>
            {screen}
          </Animated.View>
        </GestureHandlerRootView>
      </ClientProvider>
    </SafeAreaProvider>
  )
}
