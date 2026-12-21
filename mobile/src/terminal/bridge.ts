// The WebView bridge (spec §9 "Terminal"): what the xterm page posts to React Native, checked by a
// Zod schema (fail-closed: a message that does not parse is dropped, and nothing of it is logged:
// `data` is what the operator types), and the scripts React Native injects into the page.
import { z } from 'zod'
import { DimSchema, INPUT_MAX } from '@shared/remote/protocol'

/** The smallest grid the phone will view at. The pty follows the phone's size, so a measuring
 *  glitch (a 2 x 2 page) must never reach it: below this the message is dropped. */
export const MIN_COLS = 20
export const MIN_ROWS = 3
const Cols = DimSchema.min(MIN_COLS)
const Rows = DimSchema.min(MIN_ROWS)
/** Far above the most a selection can hold (2000 lines of scrollback plus the screen, at the widest
 *  phone grid); only a bound for the schema, never reached by a real selection. */
export const SELECTION_MAX = 1_000_000

export const PageMessageSchema = z.discriminatedUnion('type', [
  /** xterm is open and sized: the first `view` can be sent. */
  z.object({ type: z.literal('ready'), cols: Cols, rows: Rows }).strict(),
  /** The grid changed (the keyboard opened, the phone rotated). */
  z.object({ type: z.literal('resize'), cols: Cols, rows: Rows }).strict(),
  /** xterm could not measure its screen: no size can be sent (a failure line, not a made-up size). */
  z.object({ type: z.literal('unavailable') }).strict(),
  /** What the operator typed on the soft keyboard (xterm's `onData`). */
  z.object({ type: z.literal('data'), data: z.string().min(1).max(INPUT_MAX) }).strict(),
  /** A long-press selection ended (its text), or it was cleared (`''`). */
  z.object({ type: z.literal('selection'), text: z.string().max(SELECTION_MAX) }).strict()
])
export type PageMessage = z.infer<typeof PageMessageSchema>

/** One WebView `onMessage` string → a checked message, or null. Never throws, never echoes input. */
export function parsePageMessage(text: string): PageMessage | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = PageMessageSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** What React Native can ask of the page (`window.__cw`, `scripts/terminal-page.js`). */
export type PageCommand =
  | { type: 'write'; data: string }
  /** Clear the screen, then write: a `terminal.snapshot`. */
  | { type: 'snapshot'; data: string }
  | { type: 'enabled'; value: boolean }
  | { type: 'resize'; cols: number; rows: number }
  | { type: 'clearSelection' }
  /** Let go of focus (and so of the soft keyboard): the Chat view covers the terminal. */
  | { type: 'blur' }
  | { type: 'colors'; background: string; foreground: string; selection: string }

/** `JSON.stringify` is not enough inside a script: U+2028 and U+2029 end a line in older engines. */
function literal(value: unknown): string {
  return JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}

/** The script for `injectJavaScript`. Ends with `true`, which the WebView requires. */
export function pageScript(command: PageCommand): string {
  const { type, ...args } = command
  return `window.__cw && window.__cw.${type}(${literal(args)});true;`
}
