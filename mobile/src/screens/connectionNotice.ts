// What each connection state shows (spec §7 Goal 8; owner picks, device pass 2026-11-26). Pure.
// Connected is a pill in the top bar (`ConnectedPill`). `revoked`, `versionMismatch` and
// `badAddress` block until the phone acts, so they are a full page with one big action (none for
// `versionMismatch`: no app can be updated from the phone; its page names the older app, from the
// desktop's version in its `welcome` frame); `noAnswer`,
// `refused` and `connecting` pass, so they are the compact banner card under the bar.
import { WORDS } from '../copy'
import type { ConnectionState, UpdateApp } from '../connection/state'

export type ConnectionView =
  | { kind: 'none' }
  | {
      kind: 'banner'
      tone: 'info' | 'error'
      title: string
      detail: string | null
      /** `Last contact <time> · Last tried <time>`, the parts it has. */
      meta: string | null
      /** `Try again` shows (not while it is already trying). */
      retry: boolean
    }
  | {
      kind: 'page'
      title: string
      detail: string
      /** The big button is `Scan the code`. */ pair: boolean
    }

/** `HH:MM`, the clock time `Last contact` and `Last tried` show. */
export function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function meta(lastContactAt: number | null, lastTriedAt: number | null): string | null {
  const parts = [
    ...(lastContactAt === null ? [] : [WORDS.lastContact(clockTime(lastContactAt))]),
    ...(lastTriedAt === null ? [] : [WORDS.lastTried(clockTime(lastTriedAt))])
  ]
  return parts.length === 0 ? null : parts.join(' · ')
}

export function connectionView(
  state: ConnectionState,
  lastContactAt: number | null,
  lastTriedAt: number | null,
  updateApp: UpdateApp | null = null
): ConnectionView {
  switch (state) {
    case 'noAnswer':
      return {
        kind: 'banner',
        tone: 'info',
        title: WORDS.noAnswerTitle,
        detail: WORDS.noAnswerDetail,
        meta: meta(lastContactAt, lastTriedAt),
        retry: true
      }
    case 'refused':
      return {
        kind: 'banner',
        tone: 'error',
        title: WORDS.refusedTitle,
        detail: WORDS.refusedDetail,
        meta: meta(lastContactAt, lastTriedAt),
        retry: true
      }
    case 'connecting':
      return {
        kind: 'banner',
        tone: 'info',
        title: WORDS.connecting,
        detail: null,
        meta: null,
        retry: false
      }
    case 'revoked':
      return { kind: 'page', title: WORDS.revokedTitle, detail: WORDS.pairAgain, pair: true }
    case 'badAddress':
      return { kind: 'page', title: WORDS.badAddressTitle, detail: WORDS.pairAgain, pair: true }
    case 'versionMismatch':
      return updateApp === 'desktop'
        ? {
            kind: 'page',
            title: WORDS.updateDesktopTitle,
            detail: WORDS.updateDesktopDetail,
            pair: false
          }
        : { kind: 'page', title: WORDS.updateTitle, detail: WORDS.updateDetail, pair: false }
    case 'notPaired':
    case 'connected':
      return { kind: 'none' }
  }
}
