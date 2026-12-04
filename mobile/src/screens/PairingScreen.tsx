// Pairing, "B: explain, then scan" (owner pick): the three desktop steps and the Tailscale-only
// note, then `Scan the code`, which opens the camera. A scanned code is claimed with
// `POST /v1/remote/pair`; the token goes to Keystore-backed storage and never into a URL or a log.
import { CameraView, useCameraPermissions } from 'expo-camera'
import Constants from 'expo-constants'
import { useCallback, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { requestNotificationPermission } from '../../modules/remote-service'
import { WORDS } from '../copy'
import backPng from '../../assets/icons/back.png'
import { pair } from '../connection/pairing'
import { savePairing } from '../connection/tokenStore'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Text } from '../ui/Text'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { shape, size, space } from '../ui/tokens'
import { useClient } from './ClientContext'
import { completePairing } from './pairFlow'
import { useBack } from './useBack'

const STEPS = [WORDS.pairStep1, WORDS.pairStep2, WORDS.pairStep3]

function Step({ n, text }: { n: number; text: string }): React.JSX.Element {
  const c = useColors()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.lg,
        minHeight: size.listItem
      }}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        style={{
          width: size.icon,
          height: size.icon,
          borderRadius: shape.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.primaryCtr
        }}
      >
        <Text variant="labelMedium" tone="onPrimaryCtr">
          {String(n)}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyLarge" accessibilityLabel={`${n}. ${text}`}>
          {text}
        </Text>
      </View>
    </View>
  )
}

export function PairingScreen(): React.JSX.Element {
  const c = useColors()
  const client = useClient()
  const [permission, requestPermission] = useCameraPermissions()
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const claimed = useRef(false)

  const leaveCamera = useCallback((): boolean => {
    if (!scanning) return false
    setScanning(false)
    return true
  }, [scanning])
  useBack(leaveCamera)

  const scan = (): void => {
    setError(null)
    setScanning(true)
    if (permission?.granted !== true) {
      void requestPermission().then((result) => {
        if (!result.granted) {
          setScanning(false)
          setError(WORDS.cameraDenied)
        }
      })
    }
  }

  const onScanned = (text: string): void => {
    if (claimed.current) return
    claimed.current = true
    setBusy(true)
    void completePairing(text, {
      deviceName: Constants.deviceName ?? WORDS.defaultDeviceName,
      pair,
      save: savePairing
    })
      .then((result) => {
        if (!result.ok) {
          setError(result.message)
          setScanning(false)
          return
        }
        void requestNotificationPermission()
        client.connect({ url: result.url, token: result.token })
      })
      .finally(() => {
        claimed.current = false
        setBusy(false)
      })
  }

  if (scanning && permission?.granted === true) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <TopBar
          title={WORDS.scanTheCode}
          leading={{ icon: backPng, label: WORDS.cancel, onPress: () => setScanning(false) }}
        />
        {busy ? <Banner lines={[WORDS.pairing]} /> : null}
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={busy ? undefined : ({ data }) => onScanned(data)}
          accessibilityLabel={WORDS.scanTheCode}
        />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar title={WORDS.pair} />
      <ScrollView contentContainerStyle={{ padding: space.xxl, gap: space.lg }}>
        <Text variant="headlineSmall" accessibilityRole="header">
          {WORDS.connectTitle}
        </Text>
        <Text variant="bodyMedium" tone="onVar">
          {WORDS.pairIntro}
        </Text>
        <View>
          {STEPS.map((text, i) => (
            <Step key={text} n={i + 1} text={text} />
          ))}
        </View>
        <Text variant="bodyMedium" tone="onVar">
          {WORDS.tailscaleNote}
        </Text>
        {error !== null ? <Banner tone="error" lines={[error]} /> : null}
        <Button label={WORDS.scanTheCode} onPress={scan} busy={busy} />
      </ScrollView>
    </View>
  )
}
