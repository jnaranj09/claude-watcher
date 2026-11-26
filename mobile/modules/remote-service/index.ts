// The JS side of the native module (spec §9): `start`, `stop`, `send`, `onFrame`, `onState`. The
// native service owns the one socket; this file only lends it to the connection layer
// (`src/connection/client.ts` takes it as a `RemoteNative`, tests pass a fake).
import { PermissionsAndroid, Platform } from 'react-native'
import { requireNativeModule } from 'expo'
import type {
  NativeStartConfig,
  NativeStateEvent,
  RemoteNative
} from '../../src/connection/transport'

interface RemoteServiceNative {
  start(url: string, token: string, protocolVersion: number, appVersion: string): boolean
  stop(): void
  reconnect(): void
  send(frameJson: string): boolean
  currentState(): NativeStateEvent
  addListener(event: 'onFrame', listener: (payload: { frame: string }) => void): { remove(): void }
  addListener(event: 'onState', listener: (payload: unknown) => void): { remove(): void }
}

/** The native module as a `RemoteNative`. Call once, on Android. */
export function createRemoteNative(): RemoteNative {
  const native = requireNativeModule<RemoteServiceNative>('RemoteService')
  return {
    start: (c: NativeStartConfig) => native.start(c.url, c.token, c.protocolVersion, c.appVersion),
    stop: () => native.stop(),
    reconnect: () => native.reconnect(),
    send: (frameJson) => native.send(frameJson),
    currentState: () => native.currentState(),
    onFrame(listener) {
      const sub = native.addListener('onFrame', (p) => listener(p.frame))
      return () => sub.remove()
    },
    onState(listener) {
      const sub = native.addListener('onState', listener)
      return () => sub.remove()
    }
  }
}

/** Android 13+ asks before the first alert can show; false when refused. Not needed before 13. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return true
  const result = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')
  return result === PermissionsAndroid.RESULTS.GRANTED
}
