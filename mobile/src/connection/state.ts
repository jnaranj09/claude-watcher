// The phone's connection state (spec §7 "Phone connection states", Goal 8). `reduce` is the pure
// table; `useConnectionStore` is the zustand store the screens read. Main owns session truth: this
// holds only how the phone reaches it.
//
//   Close code 4401, or 401 on upgrade while it holds a token   → revoked
//   welcome {ok:false, code:'version_mismatch'}                  → versionMismatch
//   403, 404 or another HTTP error on upgrade                    → refused
//   No TCP connection, or no answer within the RPC timeout       → noAnswer
//   No token stored                                              → notPaired
//
// plus `connecting` (a socket is being opened, or is open and has not been welcomed) and
// `connected` (welcomed). Decisions, where the table is silent: any other close (1001 desktop
// stopping, 1013 not ready, 1006 gone) is `noAnswer`; close 1008 (what main sends after a version
// mismatch) is `versionMismatch`; an address OkHttp refuses (`badUrl`, native gave up) is `refused`; a retry after `noAnswer` or `refused` keeps that state on screen
// (no flicker to `connecting`) until the desktop answers.
import { create } from 'zustand'
import type { MainFrame } from '@shared/remote/protocol'
import { CLOSE_REVOKED, CLOSE_VERSION_MISMATCH } from './constants'
import type { NativeStateEvent } from './transport'

export const CONNECTION_STATES = [
  'notPaired',
  'connecting',
  'connected',
  'noAnswer',
  'refused',
  'revoked',
  'versionMismatch'
] as const
export type ConnectionState = (typeof CONNECTION_STATES)[number]

export interface ConnectionSnapshot {
  state: ConnectionState
  /** When a frame or the socket last came from the desktop (ms, injected clock); null before any. */
  lastContactAt: number | null
}

export type ConnectionInput =
  | { type: 'paired'; hasToken: boolean }
  | { type: 'transport'; event: NativeStateEvent }
  | { type: 'frame'; frame: MainFrame }
  /** The socket opened and no `welcome` came within the RPC timeout. */
  | { type: 'welcomeTimeout' }

export const INITIAL_CONNECTION: ConnectionSnapshot = { state: 'notPaired', lastContactAt: null }

/** States native stops reconnecting in: the phone must act (pair again, update). */
const FINAL: ReadonlySet<ConnectionState> = new Set(['revoked', 'versionMismatch', 'notPaired'])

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
      return { state: 'connecting', lastContactAt: now }
    case 'closed':
      if (event.code === CLOSE_REVOKED) return { ...prev, state: 'revoked' }
      if (event.code === CLOSE_VERSION_MISMATCH) return { ...prev, state: 'versionMismatch' }
      return prev.state === 'revoked' || prev.state === 'versionMismatch'
        ? prev
        : { ...prev, state: 'noAnswer' }
    case 'upgradeRefused':
      return { ...prev, state: event.status === 401 ? 'revoked' : 'refused' }
    case 'failed':
      return FINAL.has(prev.state) ? prev : { ...prev, state: 'noAnswer' }
    case 'badUrl':
      return FINAL.has(prev.state) ? prev : { ...prev, state: 'refused' }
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
          ? { state: 'connected', lastContactAt: now }
          : { ...prev, state: 'versionMismatch' }
      }
      return prev.state === 'connected' ? { ...prev, lastContactAt: now } : prev
    }
    case 'welcomeTimeout':
      return prev.state === 'connecting' ? { ...prev, state: 'noAnswer' } : prev
  }
}

interface ConnectionStore extends ConnectionSnapshot {
  apply(input: ConnectionInput, now: number): void
}

export const useConnectionStore = create<ConnectionStore>((set) => ({
  ...INITIAL_CONNECTION,
  apply: (input, now) =>
    set((s) => reduce({ state: s.state, lastContactAt: s.lastContactAt }, input, now))
}))
