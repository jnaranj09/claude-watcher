// What the banner under the top bar says for each connection state (spec §7, Goal 8), in the Copy
// table's words. Pure. `connecting` has no banner: the list shows placeholders and the bar says
// `Connecting…`. `revoked` and `versionMismatch` take the whole screen (`StateScreen`), so they
// are not banners either.
import { WORDS } from '../copy'
import type { ConnectionState } from '../connection/state'

export interface Notice {
  lines: string[]
  tone: 'info' | 'error'
}

/** `HH:MM`, the clock time `Last contact` shows. */
export function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function noticeFor(state: ConnectionState, lastContactAt: number | null): Notice | null {
  switch (state) {
    case 'noAnswer':
      return {
        lines: [
          WORDS.noAnswer,
          ...(lastContactAt === null ? [] : [WORDS.lastContact(clockTime(lastContactAt))])
        ],
        tone: 'info'
      }
    case 'refused':
      return { lines: [WORDS.refused], tone: 'error' }
    case 'notPaired':
    case 'connecting':
    case 'connected':
    case 'revoked':
    case 'versionMismatch':
      return null
  }
}

/** The state shows a list or a terminal that may be out of date: no status is shown as live. */
export function isStale(state: ConnectionState): boolean {
  return state === 'noAnswer' || state === 'refused'
}
