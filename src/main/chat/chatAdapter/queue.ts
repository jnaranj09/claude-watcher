// claude's message queue, replayed from transcript lines (spec 2026-12-23 phone chat composer,
// "Main"; ADR 0007): which texts the operator sent that claude still holds. Pure. Only a text the
// phone could have typed leaves (`leavesMain`): the queue also carries task notifications and
// other sessions' messages, and one of those only holds its place, so that the `dequeue` that
// names no text takes the right entry.
import { CHAT_QUEUED_MAX } from '../../../shared/remote/chat'
import type { TranscriptEntry } from '../../../shared/schemas/transcriptEntry'
import { SendTextSchema } from '../../../shared/schemas/send'
import { operatorText, SKIPPED_PREFIXES } from './items'

export type QueueEvent =
  | { kind: 'enqueue'; text: string | null }
  | { kind: 'dequeue' }
  | { kind: 'leave'; text: string }
  | { kind: 'shown'; text: string }

/** A `queue-operation` line. A `remove` or `popAll` with no text does not say which message left:
 *  no event, and the message's own line takes it out by its text. */
function operationEvent(entry: TranscriptEntry): QueueEvent | null {
  const text = typeof entry.content === 'string' ? entry.content : null
  switch (entry.operation) {
    case 'enqueue':
      return { kind: 'enqueue', text }
    case 'dequeue':
      return { kind: 'dequeue' }
    case 'remove':
    case 'popAll':
      return text === null ? null : { kind: 'leave', text }
    default:
      return null
  }
}

export function queueEvent(entry: TranscriptEntry): QueueEvent | null {
  if (entry.type === 'queue-operation') return operationEvent(entry)
  const text = operatorText(entry)
  return text === null ? null : { kind: 'shown', text }
}

export function leavesMain(text: string): boolean {
  const head = text.trimStart()
  return SendTextSchema.safeParse(text).success && !SKIPPED_PREFIXES.some((p) => head.startsWith(p))
}

type Queue = (string | null)[]

interface Replay {
  queue: Queue
  /** Texts a `dequeue` took whose own line has not shown yet: that line takes nothing more. */
  taken: string[]
}

/** Drop the oldest entry with `text`; false when there is none. */
function drop(queue: Queue, text: string): boolean {
  const at = queue.findIndex((t) => t?.trim() === text.trim())
  if (at >= 0) queue.splice(at, 1)
  return at >= 0
}

/** claude can show several messages it took as one, a text a line: drop each; false when it is no
 *  such message. */
function dropJoined(taken: string[], shown: string): boolean {
  const lines = shown.split('\n')
  return lines.length > 1 && lines.filter((line) => drop(taken, line)).length > 0
}

function dropShown({ queue, taken }: Replay, text: string): void {
  if (drop(taken, text) || dropJoined(taken, text)) return
  drop(queue, text)
}

function apply(replay: Replay, event: QueueEvent): void {
  const { queue, taken } = replay
  switch (event.kind) {
    case 'enqueue':
      queue.push(event.text)
      return
    case 'dequeue': {
      const text = queue.shift()
      if (typeof text === 'string') taken.push(text)
      return
    }
    case 'shown':
      dropShown(replay, event.text)
      return
    case 'leave': {
      if (drop(queue, event.text) || drop(taken, event.text)) return
      const unnamed = queue.indexOf(null)
      if (unnamed >= 0) queue.splice(unnamed, 1)
    }
  }
}

/** The texts still queued after `events` (oldest first), oldest first, the newest
 *  `CHAT_QUEUED_MAX`. */
export function replayQueue(events: readonly QueueEvent[]): string[] {
  const replay: Replay = { queue: [], taken: [] }
  for (const event of events) apply(replay, event)
  return replay.queue
    .filter((t): t is string => t !== null && leavesMain(t))
    .slice(-CHAT_QUEUED_MAX)
}
