// What the Chat draws after the conversation's last item (spec 2026-12-23 "Phone", M3): the pending
// messages and claude's dots. Pure: the card, the queue and the activity come in as values.
import { CHAT_QUIET_MS } from '@shared/remote/chat'
import { canRetry, type PendingMessage, type PendingState } from './chatInputStore'
import { isQueued, queuedIndex } from './queuedText'

export type DotsState = 'moving' | 'quiet' | 'unknown'
export type PendingLabel = 'sending' | 'queued' | 'notSent' | 'mayHaveArrived' | null

export interface TailBubble {
  message: PendingMessage
  label: PendingLabel
  /** A tap puts the text back into the box. */
  editable: boolean
  /** `Try again` is on: a tap now would send. */
  retryable: boolean
}

export interface ChatTail {
  /** Sent while claude was not working. */
  above: TailBubble[]
  dots: { state: DotsState; quietFor: string | null } | null
  /** Sent while claude worked, and every queued one. */
  below: TailBubble[]
}

interface TailInput {
  pending: readonly PendingMessage[]
  queued: readonly string[]
  working: boolean
  connected: boolean
  needsAnswer: boolean
  exited: boolean
  quietMs: number | null
  fresh: boolean
}

const QUIET_STEP_MS = 10_000
const MINUTE_S = 60

/** How long nothing new showed, in steps of 10 s, then in whole minutes: a number that ticks every
 *  second would ask for attention. */
export function quietWords(ms: number): string {
  const seconds = Math.floor(ms / QUIET_STEP_MS) * (QUIET_STEP_MS / 1000)
  return seconds < MINUTE_S ? `${seconds}s` : `${Math.floor(seconds / MINUTE_S)}m`
}

/** The messages `queued` speaks of: each queued text goes to the newest message with it. */
function queuedIds(pending: readonly PendingMessage[], queued: readonly string[]): Set<number> {
  const left = [...queued]
  const ids = new Set<number>()
  for (const { id, text, state } of [...pending].reverse()) {
    if (state.kind !== 'sent' && state.kind !== 'unknown') continue
    const at = queuedIndex(left, text)
    if (at === -1) continue
    left.splice(at, 1)
    ids.add(id)
  }
  return ids
}

const LABELS: Record<PendingState['kind'], PendingLabel> = {
  sending: 'sending',
  sent: null,
  refused: 'notSent',
  unknown: 'mayHaveArrived'
}

/** `takeBack`'s own rule, so that a bubble that looks tappable always answers the tap. */
function editable({ state, text }: PendingMessage, queued: readonly string[]): boolean {
  return state.kind === 'refused' || (state.kind === 'unknown' && !isQueued(queued, text))
}

function dotsOf(input: TailInput): ChatTail['dots'] {
  if (!input.connected || !input.working) return null
  const { quietMs, fresh } = input
  if (!fresh || quietMs === null) return { state: 'unknown', quietFor: null }
  if (quietMs < CHAT_QUIET_MS) return { state: 'moving', quietFor: null }
  return { state: 'quiet', quietFor: quietWords(quietMs) }
}

export function chatTail(input: TailInput): ChatTail {
  const { pending, queued } = input
  const inQueue = queuedIds(pending, queued)
  const sending = pending.some((m) => m.state.kind === 'sending')
  const maySend = input.connected && !input.needsAnswer && !input.exited && !sending
  const tail: ChatTail = { above: [], dots: dotsOf(input), below: [] }
  for (const message of pending) {
    const label = inQueue.has(message.id) ? 'queued' : LABELS[message.state.kind]
    const bubble: TailBubble = {
      message,
      label,
      editable: !input.exited && editable(message, queued),
      retryable: maySend && canRetry(message.state)
    }
    const after = message.working || label === 'queued'
    tail[after ? 'below' : 'above'].push(bubble)
  }
  return tail
}
