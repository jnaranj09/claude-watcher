// The JS side of the native module (spec §9): `start`, `stop`, `send`, `onFrame`, `onState`. The
// native service owns the one socket; this file only lends it to the connection layer
// (`src/connection/client.ts` takes it as a `RemoteNative`, tests pass a fake). The file functions
// (share intent, cache copies, Downloads, open chooser) are lent the same way as a `FilesNative`.
import { PermissionsAndroid, Platform } from 'react-native'
import { requireNativeModule } from 'expo'
import type {
  NativeStartConfig,
  NativeStateEvent,
  RemoteNative
} from '../../src/connection/transport'
import {
  parseSharedFiles,
  type FilesNative,
  type SharedFile
} from '../../src/connection/filesNative'

interface RemoteServiceNative {
  start(url: string, token: string, protocolVersion: number, appVersion: string): boolean
  stop(): void
  reconnect(): void
  send(frameJson: string): boolean
  currentState(): NativeStateEvent
  addListener(event: 'onFrame', listener: (payload: { frame: string }) => void): { remove(): void }
  addListener(event: 'onState', listener: (payload: unknown) => void): { remove(): void }
  takeSharedFiles(): Promise<unknown>
  deleteCacheFile(uri: string): void
  saveToDownloads(cacheUri: string, name: string, mime: string): Promise<string>
  openWith(contentUri: string, mime: string): boolean
  exists(contentUri: string): boolean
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

/** The native module's file functions as a `FilesNative`. Call once, on Android. */
export function createFilesNative(): FilesNative {
  const native = requireNativeModule<RemoteServiceNative>('RemoteService')
  return {
    takeSharedFiles: async (): Promise<SharedFile[]> =>
      parseSharedFiles(await native.takeSharedFiles(), (m) => console.warn(m)),
    deleteCacheFile: (uri) => native.deleteCacheFile(uri),
    saveToDownloads: (cacheUri, name, mime) => native.saveToDownloads(cacheUri, name, mime),
    openWith: (contentUri, mime) => native.openWith(contentUri, mime),
    exists: (contentUri) => native.exists(contentUri)
  }
}

/** Android 13+ asks before the first alert can show; false when refused. Not needed before 13. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return true
  const result = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')
  return result === PermissionsAndroid.RESULTS.GRANTED
}
