// The extra-keys row and the sticky Ctrl and Alt (spec §9 "Terminal"): what each key sends, and how
// a latched modifier changes the next chunk. Pure. Allow and Deny are NOT here: they send claude's
// own keys from `@shared/remote/keys` (see `ExtraKeys.tsx`).

export type ExtraKeyId =
  | 'esc'
  | 'tab'
  | 'ctrl'
  | 'alt'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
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
}

export const EXTRA_KEYS: readonly ExtraKey[] = [
  { id: 'esc', label: 'Esc', name: 'Escape', sends: '\x1b' },
  { id: 'tab', label: 'Tab', name: 'Tab', sends: '\t' },
  { id: 'ctrl', label: 'Ctrl', name: 'Control', sends: null },
  { id: 'alt', label: 'Alt', name: 'Alt', sends: null },
  { id: 'up', label: '↑', name: 'Arrow up', sends: '\x1b[A' },
  { id: 'down', label: '↓', name: 'Arrow down', sends: '\x1b[B' },
  { id: 'left', label: '←', name: 'Arrow left', sends: '\x1b[D' },
  { id: 'right', label: '→', name: 'Arrow right', sends: '\x1b[C' },
  { id: 'slash', label: '/', name: 'Slash', sends: '/' },
  { id: 'pipe', label: '|', name: 'Pipe', sends: '|' },
  { id: 'tilde', label: '~', name: 'Tilde', sends: '~' }
]

export interface Modifiers {
  ctrl: boolean
  alt: boolean
}

export const NO_MODIFIERS: Modifiers = { ctrl: false, alt: false }

/** Tap Ctrl or Alt: latch it, or let it go. */
export function toggleModifier(mods: Modifiers, which: 'ctrl' | 'alt'): Modifiers {
  return { ...mods, [which]: !mods[which] }
}

/**
 * The chunk to send for `data` typed while `mods` are latched. Ctrl turns a letter or one of
 * `@[\]^_` into its control code (`c` becomes ETX); Alt prefixes ESC. Both latches are used up by
 * the chunk (the caller resets them). Anything else passes through.
 */
export function applyModifiers(data: string, mods: Modifiers): string {
  let out = data
  if (mods.ctrl && out.length === 1) {
    const code = out.toUpperCase().charCodeAt(0)
    if (code >= 0x40 && code <= 0x5f) out = String.fromCharCode(code - 0x40)
  }
  if (mods.alt) out = `\x1b${out}`
  return out
}
