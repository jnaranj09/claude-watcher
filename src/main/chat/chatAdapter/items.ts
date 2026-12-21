// One transcript line on the walk → what it shows (spec 2026-12-16 "Main", `chatAdapter/`; D6, D42,
// E29, R8). A line gives at most one item (prompt, command, answer or a marker) plus the tool calls
// it makes; the caller folds calls. All `text` blocks of one assistant line join with a blank line
// into ONE answer; its `tool_use` blocks are newer than its text and fold under id `…:1` (R8).
// - Skipped, not counted (known shapes): `isMeta` lines, `thinking` blocks, `tool_result` user
//   lines, `attachment` lines, `system` lines (the boundary only steers the walk), file-history and
//   summary lines, and user text starting with one of `SKIPPED_PREFIXES`.
// - Skipped and counted: an entry of an unknown `type`, a content block of an unknown type, a
//   user or assistant line with no message.
// The answer's text goes out whole in `chat.item` (`answerFullText`).
import { CHAT_ITEM_TEXT_MAX, type ChatItem } from '../../../shared/remote/chat'
import {
  TranscriptEntrySchema,
  type TranscriptEntry
} from '../../../shared/schemas/transcriptEntry'
import { INTERRUPT_MARKERS } from '../../hooks/transcriptSignal'
import { cutText } from './blocks'

/** An item built on the walk. An answer is lexed later, only if it goes into the page (E17). */
export type LineItem =
  | { kind: 'ready'; item: ChatItem }
  | { kind: 'answer'; id: string; raw: string; cut: boolean }

export interface LineParts {
  item: LineItem | null
  /** The tool calls of the line, in order; null when it makes none. Names are the string ones. */
  calls: { names: string[]; count: number } | null
  /** Content this line holds that the adapter does not know (counted, never logged). */
  skipped: number
}

const NONE: LineParts = { item: null, calls: null, skipped: 0 }
const COUNTED: LineParts = { item: null, calls: null, skipped: 1 }

/** User text that is claude's own output, not the operator's words (D42). A `<command-message>`
 *  that also holds `<command-name>` is a command (E29), checked first. */
const SKIPPED_PREFIXES = [
  '<task-notification>',
  '<command-message>',
  '<local-command-stdout>',
  '<local-command-stderr>',
  '<bash-stdout>',
  '<bash-stderr>'
]

const ready = (item: ChatItem): LineParts => ({ ...NONE, item: { kind: 'ready', item } })

function tagText(text: string, tag: string): string {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)(?:</${tag}>|$)`).exec(text)
  return cutText((m?.[1] ?? '').trim(), CHAT_ITEM_TEXT_MAX).text
}

function prompt(id: string, text: string): LineParts {
  const c = cutText(text, CHAT_ITEM_TEXT_MAX)
  return ready({ kind: 'prompt', id, text: c.text, cut: c.cut })
}

function fromUserText(id: string, text: string): LineParts {
  const head = text.trimStart()
  if (INTERRUPT_MARKERS.has(text.trim())) return ready({ kind: 'interrupted', id })
  const commandLed = head.startsWith('<command-name>') || head.startsWith('<command-message>')
  if (commandLed && head.includes('<command-name>')) {
    return ready({ kind: 'command', id, name: tagText(head, 'command-name') })
  }
  if (head.startsWith('<bash-input>')) return prompt(id, `! ${tagText(head, 'bash-input')}`)
  if (SKIPPED_PREFIXES.some((p) => head.startsWith(p)) || text === '') return NONE
  return prompt(id, text)
}

type Parts = NonNullable<NonNullable<TranscriptEntry['message']>['content']>

function userParts(entry: TranscriptEntry, id: string): LineParts {
  if (entry.isCompactSummary === true) return ready({ kind: 'compacted', id })
  const content: Parts | undefined = entry.message?.content
  if (content === undefined) return COUNTED
  if (typeof content === 'string') return fromUserText(id, content)
  if (content.some((p) => p.type === 'tool_result')) return NONE
  const pieces: string[] = []
  let skipped = 0
  for (const p of content) {
    if (p.type === 'text' && p.text !== undefined) pieces.push(p.text)
    else if (p.type === 'image') pieces.push('[image]')
    else skipped += 1
  }
  return { ...fromUserText(id, pieces.join('\n\n')), skipped }
}

interface AssistantContent {
  texts: string[]
  calls: { names: string[]; count: number }
  skipped: number
}

function assistantContent(content: Parts): AssistantContent {
  if (typeof content === 'string')
    return { texts: [content], calls: { names: [], count: 0 }, skipped: 0 }
  const out: AssistantContent = { texts: [], calls: { names: [], count: 0 }, skipped: 0 }
  for (const p of content) {
    if (p.type === 'text' && p.text !== undefined) out.texts.push(p.text)
    else if (p.type === 'tool_use') {
      out.calls.count += 1
      if (typeof p.name === 'string') out.calls.names.push(p.name)
    } else if (p.type !== 'thinking') out.skipped += 1
  }
  return out
}

/** The answer text of one assistant line (its text blocks joined), or null when it has none. */
function answerText(texts: readonly string[]): string | null {
  const joined = texts.join('\n\n')
  return joined === '' ? null : joined
}

function assistantParts(entry: TranscriptEntry, id: string): LineParts {
  const content = entry.message?.content
  if (content === undefined) return COUNTED
  const c = assistantContent(content)
  const text = answerText(c.texts)
  const raw = text === null ? null : cutText(text, CHAT_ITEM_TEXT_MAX)
  return {
    item: raw === null ? null : { kind: 'answer', id, raw: raw.text, cut: raw.cut },
    calls: c.calls.count > 0 ? c.calls : null,
    skipped: c.skipped
  }
}

const QUIET_TYPES = new Set(['system', 'attachment', 'file-history-snapshot', 'summary'])

/** What one line on the walk shows. `id` is `<offset>:<uuid>` of the line. */
export function lineParts(entry: TranscriptEntry, id: string): LineParts {
  if (entry.isMeta === true) return NONE
  if (entry.isApiErrorMessage === true) return ready({ kind: 'apiError', id })
  if (entry.type === 'user') return userParts(entry, id)
  if (entry.type === 'assistant') return assistantParts(entry, id)
  return entry.type !== undefined && QUIET_TYPES.has(entry.type) ? NONE : COUNTED
}

/** The whole markdown of the answer one line holds (`chat.item`), or null when the line holds no
 *  answer (not JSON, not an assistant text line, an API error). */
export function answerFullText(line: string): string | null {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    return null // the caller answers `item_stale` / `invalid_request`
  }
  const parsed = TranscriptEntrySchema.safeParse(raw)
  if (!parsed.success) return null
  const entry = parsed.data
  const content = entry.message?.content
  if (entry.type !== 'assistant' || entry.isMeta === true || entry.isApiErrorMessage === true) {
    return null
  }
  return content === undefined ? null : answerText(assistantContent(content).texts)
}
