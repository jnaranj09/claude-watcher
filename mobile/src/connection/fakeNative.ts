// A fake `RemoteNative` for the connection tests: records what JS sends and lets a test push
// native events and frames.
import type { NativeStartConfig, NativeStateEvent, RemoteNative } from './transport'

export interface FakeNative extends RemoteNative {
  sent: string[]
  started: NativeStartConfig[]
  stops: number
  startResult: boolean
  reconnects: number
  open: boolean
  emitState(event: unknown): void
  emitFrame(json: string): void
}

export function createFakeNative(): FakeNative {
  const frameListeners = new Set<(json: string) => void>()
  const stateListeners = new Set<(event: unknown) => void>()
  const fake: FakeNative = {
    sent: [],
    started: [],
    stops: 0,
    startResult: true,
    reconnects: 0,
    open: false,
    start(config) {
      fake.started.push(config)
      return fake.startResult
    },
    stop() {
      fake.stops++
      fake.open = false
    },
    reconnect() {
      fake.reconnects++
    },
    send(json) {
      if (!fake.open) return false
      fake.sent.push(json)
      return true
    },
    currentState: (): NativeStateEvent => (fake.open ? { kind: 'open' } : { kind: 'stopped' }),
    onFrame(listener) {
      frameListeners.add(listener)
      return () => frameListeners.delete(listener)
    },
    onState(listener) {
      stateListeners.add(listener)
      return () => stateListeners.delete(listener)
    },
    emitState(event) {
      if (typeof event === 'object' && event !== null && 'kind' in event) {
        fake.open = (event as { kind: string }).kind === 'open'
      }
      for (const l of [...stateListeners]) l(event)
    },
    emitFrame(json) {
      for (const l of [...frameListeners]) l(json)
    }
  }
  return fake
}
