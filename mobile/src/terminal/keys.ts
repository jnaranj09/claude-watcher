// The extra-keys row and the sticky Ctrl and Alt (spec §9 "Terminal"): what each key sends, which
// keys repeat while held and how fast, and how a latched modifier changes the next chunk. Pure.
// Allow and Deny are NOT here: they send claude's own keys from `@shared/remote/keys` (see
// `ExtraKeys.tsx`). Only the arrows repeat: a held Esc would send many Escapes, and a double Esc
// opens claude's rewind menu (spec 2026-11-28 phone key repeat).

export type ExtraKeyId =
  | 'esc'
  | 'tab'
  | 'ctrl'
  | 'alt'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'home'
  | 'end'
  | 'slash'
  | 'pipe'
  | 'tilde'

export interface ExtraKey {
  id: ExtraKeyId
  /** The visible label (a glyph for the arrows). */
  label: string
  /** The TalkBack name. */
  name: string
  /** What the key sends; `null` for a latching modifier. */
  sends: string | null
  /** Held down, the key sends again and again (`repeatDelayMs`). */
  repeats: boolean
}

export const EXTRA_KEYS: readonly ExtraKey[] = [
  { id: 'esc', label: 'Esc', name: 'Escape', sends: '\x1b', repeats: false },
  { id: 'tab', label: 'Tab', name: 'Tab', sends: '\t', repeats: false },
  { id: 'ctrl', label: 'Ctrl', name: 'Control', sends: null, repeats: false },
  { id: 'alt', label: 'Alt', name: 'Alt', sends: null, repeats: false },
  { id: 'up', label: '↑', name: 'Arrow up', sends: '\x1b[A', repeats: true },
  { id: 'down', label: '↓', name: 'Arrow down', sends: '\x1b[B', repeats: true },
  { id: 'left', label: '←', name: 'Arrow left', sends: '\x1b[D', repeats: true },
  { id: 'right', label: '→', name: 'Arrow right', sends: '\x1b[C', repeats: true },
  { id: 'home', label: 'Home', name: 'Home', sends: '\x1b[H', repeats: false },
  { id: 'end', label: 'End', name: 'End', sends: '\x1b[F', repeats: false },
  { id: 'slash', label: '/', name: 'Slash', sends: '/', repeats: false },
  { id: 'pipe', label: '|', name: 'Pipe', sends: '|', repeats: false },
  { id: 'tilde', label: '~', name: 'Tilde', sends: '~', repeats: false }
]

/** The wait before the first repeat of a held key. */
const REPEAT_DELAY_MS = 400
/** The gap between the first two repeats; each later gap is `REPEAT_STEP_MS` shorter. */
const REPEAT_START_MS = 80
const REPEAT_STEP_MS = 2
/** The shortest gap: about 40 keys a second. */
const REPEAT_MIN_MS = 25

/**
 * How long a held key waits before repeat number `tick` (0 = the first). Starts slow so a short
 * hold stays exact, then speeds up so a long hold crosses a long prompt fast.
 */
export function repeatDelayMs(tick: number): number {
  if (tick <= 0) return REPEAT_DELAY_MS
  return Math.max(REPEAT_MIN_MS, REPEAT_START_MS - REPEAT_STEP_MS * (tick - 1))
}

export interface Modifiers {
  ctrl: boolean
  alt: boolean
}

export const NO_MODIFIERS: Modifiers = { ctrl: false, alt: false }

/** Tap Ctrl or Alt: latch it, or let it go. */
export function toggleModifier(mods: Modifiers, which: 'ctrl' | 'alt'): Modifiers {
  return { ...mods, [which]: !mods[which] }
}

/** The last letter of an arrow, Home or End (`ESC [` and one letter), which take the xterm modifier form. */
const CURSOR_FINALS = 'ABCDHF'

/** The final letter when `data` is an arrow, Home or End; otherwise null. */
function cursorFinal(data: string): string | null {
  const final = data[2]
  if (data.length !== 3 || !data.startsWith('\x1b[') || final === undefined) return null
  return CURSOR_FINALS.includes(final) ? final : null
}

/**
 * The chunk to send for `data` typed while `mods` are latched. Ctrl turns a letter or one of
 * `@[\]^_` into its control code (`c` becomes ETX), and an arrow, Home or End into the xterm
 * Ctrl form (`ESC [ D` becomes `ESC [ 1 ; 5 D`); Alt prefixes ESC. Both latches are used up by
 * the chunk (the caller resets them). Anything else passes through.
 */
export function applyModifiers(data: string, mods: Modifiers): string {
  let out = data
  const cursor = cursorFinal(out)
  if (mods.ctrl && cursor !== null) out = `\x1b[1;5${cursor}`
  else if (mods.ctrl && out.length === 1) {
    const code = out.toUpperCase().charCodeAt(0)
    if (code >= 0x40 && code <= 0x5f) out = String.fromCharCode(code - 0x40)
  }
  if (mods.alt) out = `\x1b${out}`
  return out
}
