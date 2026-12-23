// What on claude's screen proves that it does something (spec 2026-12-23 phone chat composer,
// "Main"; ADR 0007). Pure: it reads a `ScreenRead`, nothing else. The signs are the rows above the
// input box and the token count: claude redraws its spinner, timers and tool mark while the API is
// stalled, so none of those is a sign. The rows are the operator's conversation: never logged,
// never sent.
import { findBox } from '../send/inputLine'
import type { ScreenRead } from '../send/screenRead'

export interface ScreenSigns {
  rows: string[]
  tokens: string | null
}

export interface SignsBase {
  rows: string[]
  /** The last count seen: the spinner row does not always draw it. */
  lastTokens: string | null
}

const ROWS_KEPT = 12
const SPINNER_GLYPH = /^[·✢✳✶✻✽*]/
const DURATION = /\b(?:\d+h )?(?:\d+m )?\d+s\b/g
const TOOL_BULLET = /^\s*[●⏺]/
const TOKENS = /([\d.,]+[kKmM]?) tokens/

const isSpinnerRow = (row: string): boolean =>
  SPINNER_GLYPH.test(row) && (row.includes('…') || row.includes('Waiting for API'))

const steady = (row: string): string => row.replace(DURATION, '').replace(TOOL_BULLET, '').trim()

/** Null when claude's input box is not on screen: nothing can be told. */
export function screenSigns(screen: ScreenRead): ScreenSigns | null {
  const box = findBox(screen)
  if (box === null) return null
  const above = screen.rows.slice(0, box[0]).map((row) => row.map((c) => c.ch).join(''))
  const spinner = above.findLastIndex(isSpinnerRow)
  const said = spinner < 0 ? above : above.slice(0, spinner)
  return {
    rows: said
      .map(steady)
      .filter((row) => row !== '')
      .slice(-ROWS_KEPT),
    tokens: TOKENS.exec(above[spinner] ?? '')?.[1] ?? null
  }
}

const sameRows = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((row, i) => row === b[i])

/** The next baseline, and whether `signs` show something new. A first screen only sets it. */
export function foldSigns(
  base: SignsBase | null,
  signs: ScreenSigns
): { base: SignsBase; changed: boolean } {
  const lastTokens = signs.tokens ?? base?.lastTokens ?? null
  const changed =
    base !== null && (!sameRows(base.rows, signs.rows) || lastTokens !== base.lastTokens)
  return { base: { rows: signs.rows, lastTokens }, changed }
}
