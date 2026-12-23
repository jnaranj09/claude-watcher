// The screen signs of claude's activity (spec 2026-12-23 phone chat composer, "Main",
// `screenSigns.ts`), on drawn rows. Real captures: `activity.invariant.test.ts`.
import { describe, expect, it } from 'vitest'
import type { ScreenRead } from '../send/screenRead'
import { screenSigns } from './screenSigns'

const COLS = 40
const RULE = '─'.repeat(COLS)

function screen(above: string[], under: string[] = ['❯']): ScreenRead {
  const rows = [...above, RULE, ...under, RULE].map((text) =>
    [...text.padEnd(COLS)].map((ch) => ({ ch, dim: false }))
  )
  return { rows, cursorRow: above.length + 1, cursorCol: 2, cursorHidden: false, cols: COLS }
}

const rowsOf = (above: string[]): string[] | undefined => screenSigns(screen(above))?.rows

describe('screenSigns', () => {
  it('a screen with no input box cannot be read', () => {
    expect(screenSigns(screen(['● hello'], ['no prompt here']))).toBeNull()
  })

  it.each(['12s', '4m 14s', '1h 2m 3s'])('removes the duration %s', (duration) => {
    expect(rowsOf([`  run (${duration})`])).toEqual(['run ()'])
  })

  it('a tool row reads the same with its bullet on and off', () => {
    expect(rowsOf(['● Waiting'])).toEqual(rowsOf(['  Waiting']))
    expect(rowsOf(['● Waiting'])).toEqual(['Waiting'])
  })

  it('leaves out everything from the lowest spinner row to the box', () => {
    const above = ['● said', '✻ old…', '● more', '✽ Forming… (3s · ↓ 16 tokens)', '  ◐ medium']
    expect(screenSigns(screen(above))).toEqual({
      rows: ['said', '✻ old…', 'more'],
      tokens: '16'
    })
  })

  it.each([...'·✢✳✶✻✽*'])('a row that starts with %s and still runs is the spinner', (glyph) => {
    expect(rowsOf(['● said', `${glyph} Forming… (3s)`])).toEqual(['said'])
  })

  it('a notice that claude waits for the API is a spinner row', () => {
    expect(rowsOf(['● said', '✻ Waiting for API response · retry', '  check it'])).toEqual(['said'])
  })

  it('a markdown row that starts with a star is not a spinner row', () => {
    expect(rowsOf(['* item', '  next'])).toEqual(['* item', 'next'])
  })

  it('keeps the last 12 rows and drops empty ones', () => {
    const above = Array.from({ length: 14 }, (_, i) => [`row ${i}`, '']).flat()
    expect(rowsOf(above)).toEqual(Array.from({ length: 12 }, (_, i) => `row ${i + 2}`))
  })

  it.each([
    ['✽ Forming… (9s · ↓ 1.2k tokens)', '1.2k'],
    ['· Churning…', null]
  ])('the token count of %s', (spinner, tokens) => {
    expect(screenSigns(screen([spinner]))?.tokens).toBe(tokens)
  })
})
