// The phone's connection state (spec §7 "Phone connection states", Goal 8). `reduce` is the pure
// table; `useConnectionStore` is the zustand store the screens read. Main owns session truth: this
// holds only how the phone reaches it.
//
//   Close code 4401, or 401 on upgrade while it holds a token   → revoked
//   welcome {ok:false, code:'version_mismatch'}                  → versionMismatch, and which app
//     to update (`updateApp`): the desktop's `protocolVersion` in the frame above the phone's is
//     `phone`; below it, or no version in the frame (a desktop from before it sent one), `desktop`
//   403, 404 or another HTTP error on upgrade                    → refused
//   An address OkHttp refuses to build a request for (`badUrl`)   → badAddress
//   No TCP connection, or no answer within the RPC timeout       → noAnswer
//   No token stored                                              → notPaired
//
// plus `connecting` (a socket is being opened, or is open and has not been welcomed) and
// `connected` (welcomed). Decisions, where the table is silent: any other close (1001 desktop
// stopping, 1013 not ready, 1006 gone) is `noAnswer`; close 1008 (what main sends after a version
// mismatch) is `versionMismatch`; an address OkHttp refuses (`badUrl`, native gave up) is `badAddress` (blocking, like `revoked`); a retry after `noAnswer` or `refused` keeps that state on screen
// (no flicker to `connecting`) until the desktop answers.
import { create } from 'zustand'
import { PROTOCOL_VERSION, type MainFrame } from '@shared/remote/protocol'
import { CLOSE_REVOKED, CLOSE_VERSION_MISMATCH } from './constants'
import type { NativeStateEvent } from './transport'

export const CONNECTION_STATES = [
  'notPaired',
  'connecting',
  'connected',
  'noAnswer',
  'refused',
  'badAddress',
  'revoked',
  'versionMismatch'
] as const
export type ConnectionState = (typeof CONNECTION_STATES)[number]

export interface ConnectionSnapshot {
  state: ConnectionState
  /** When a frame or the socket last came from the desktop (ms, injected clock); null before any. */
  lastContactAt: number | null
  /** When the operator last pressed `Try again` (ms, injected clock); null before any. */
  lastTriedAt?: number | null
  /** On `versionMismatch`, the older side, the app to update; null when the phone cannot tell
   *  (a 1008 close with no `welcome` frame). */
  updateApp?: UpdateApp | null
}

export type UpdateApp = 'phone' | 'desktop'

/** The older side of a version mismatch: the desktop's version comes in its `welcome` frame. */
function olderSide(desktopProtocol: number | undefined): UpdateApp {
  return desktopProtocol !== undefined && desktopProtocol > PROTOCOL_VERSION ? 'phone' : 'desktop'
}

export type ConnectionInput =
  | { type: 'paired'; hasToken: boolean }
  | { type: 'transport'; event: NativeStateEvent }
  | { type: 'frame'; frame: MainFrame }
  /** The socket opened and no `welcome` came within the RPC timeout. */
  | { type: 'welcomeTimeout' }
  /** The operator pressed `Try again`. */
  | { type: 'tried' }

export const INITIAL_CONNECTION: Required<ConnectionSnapshot> = {
  state: 'notPaired',
  lastContactAt: null,
  lastTriedAt: null,
  updateApp: null
}

/** States native stops reconnecting in: the phone must act (pair again, update). */
const FINAL: ReadonlySet<ConnectionState> = new Set([
  'revoked',
  'versionMismatch',
  'badAddress',
  'notPaired'
])

function transport(
  prev: ConnectionSnapshot,
  event: NativeStateEvent,
  now: number
): ConnectionSnapshot {
  if (prev.state === 'notPaired') return prev
  switch (event.kind) {
    case 'connecting':
      if (FINAL.has(prev.state) || prev.state === 'noAnswer' || prev.state === 'refused')
        return prev
      return { ...prev, state: 'connecting' }
    case 'open':
      return { ...prev, state: 'connecting', lastContactAt: now }
    case 'closed':
      if (event.code === CLOSE_REVOKED) return { ...prev, state: 'revoked' }
      // The `welcome` before it said which app to update; a 1008 with no such frame cannot tell.
      if (event.code === CLOSE_VERSION_MISMATCH)
        return prev.state === 'versionMismatch'
          ? prev
          : { ...prev, state: 'versionMismatch', updateApp: null }
      return prev.state === 'revoked' || prev.state === 'versionMismatch'
        ? prev
        : { ...prev, state: 'noAnswer' }
    case 'upgradeRefused':
      return { ...prev, state: event.status === 401 ? 'revoked' : 'refused' }
    case 'failed':
      return FINAL.has(prev.state) ? prev : { ...prev, state: 'noAnswer' }
    case 'badUrl':
      return FINAL.has(prev.state) ? prev : { ...prev, state: 'badAddress' }
    case 'stopped':
      return prev
  }
}

export function reduce(
  prev: ConnectionSnapshot,
  input: ConnectionInput,
  now: number
): ConnectionSnapshot {
  switch (input.type) {
    case 'paired':
      if (!input.hasToken) return { ...prev, state: 'notPaired' }
      // A new token (pairing again) restarts from any state that needed the phone to act.
      return FINAL.has(prev.state) ? { ...prev, state: 'connecting' } : prev
    case 'transport':
      return transport(prev, input.event, now)
    case 'frame': {
      if (prev.state === 'notPaired') return prev
      const frame = input.frame
      if (frame.type === 'welcome') {
        return frame.ok
          ? { ...prev, state: 'connected', lastContactAt: now }
          : { ...prev, state: 'versionMismatch', updateApp: olderSide(frame.protocolVersion) }
      }
      return prev.state === 'connected' ? { ...prev, lastContactAt: now } : prev
    }
    case 'tried':
      return { ...prev, lastTriedAt: now }
    case 'welcomeTimeout':
      return prev.state === 'connecting' ? { ...prev, state: 'noAnswer' } : prev
  }
}

interface ConnectionStore extends Required<ConnectionSnapshot> {
  apply(input: ConnectionInput, now: number): void
}

export const useConnectionStore = create<ConnectionStore>((set) => ({
  ...INITIAL_CONNECTION,
  apply: (input, now) =>
    set((s) =>
      reduce(
        {
          state: s.state,
          lastContactAt: s.lastContactAt,
          lastTriedAt: s.lastTriedAt,
          updateApp: s.updateApp
        },
        input,
        now
      )
    )
}))
