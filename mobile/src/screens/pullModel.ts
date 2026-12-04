// The pull-to-refresh state machine (phone-motion design D2, "Pull" table). Pure: the screen feeds
// events and runs each returned effect once. Any pair the table does not name changes nothing.
import { motion } from '../ui/tokens'

export type PullState =
  | { kind: 'idle' }
  | { kind: 'pulling' }
  | { kind: 'armed' }
  | { kind: 'refreshing' }
  | { kind: 'failed' }

export type PullEvent =
  | { type: 'drag'; distance: number; atTop: boolean } // distance >= 0, finger down
  | { type: 'release' }
  | { type: 'done' }
  | { type: 'failed' }
  | { type: 'tryAgain' }
  | { type: 'snapshot' }
  | { type: 'disconnect' }

export type PullEffect = 'tick' | 'resync' | 'showBanner' | 'clearBanner'

export const PULL_IDLE: PullState = { kind: 'idle' }

type PullResult = { state: PullState; effects: PullEffect[] }

const IDLE_OUT: PullResult = { state: { kind: 'idle' }, effects: [] }

export function pull(state: PullState, event: PullEvent): PullResult {
  const same: PullResult = { state, effects: [] }
  const to = (kind: PullState['kind'], effects: PullEffect[] = []): PullResult => ({
    state: { kind } as PullState,
    effects
  })
  switch (state.kind) {
    case 'idle':
      return event.type === 'drag' && event.atTop && event.distance > 0 ? to('pulling') : same
    case 'pulling':
    case 'armed': {
      if (event.type === 'disconnect') return to('idle', ['clearBanner'])
      if (event.type === 'drag') {
        const arms = event.distance >= motion.pullArm
        if (state.kind === 'pulling') return arms ? to('armed', ['tick']) : same
        return arms ? same : to('pulling')
      }
      if (event.type === 'release') {
        return state.kind === 'armed' ? to('refreshing', ['resync']) : IDLE_OUT
      }
      return same
    }
    case 'refreshing':
      if (event.type === 'done') return to('idle')
      if (event.type === 'failed') return to('failed', ['showBanner'])
      if (event.type === 'disconnect') return to('idle', ['clearBanner'])
      return same
    case 'failed':
      if (event.type === 'drag') {
        return event.atTop && event.distance > 0 ? to('pulling', ['clearBanner']) : same
      }
      if (event.type === 'tryAgain') return to('refreshing', ['clearBanner', 'resync'])
      if (event.type === 'snapshot' || event.type === 'disconnect') {
        return to('idle', ['clearBanner'])
      }
      return same
  }
}
