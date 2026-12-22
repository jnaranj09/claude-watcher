// Spec 2026-12-21 "The input-line reader": the mirror's `readScreen()` gives the guarded send the
// viewport as cells (character + dim flag), the cursor and whether it is hidden.
import { describe, it, expect } from 'vitest'
import { createTerminalMirror, type TerminalMirror } from './terminalMirror'
import type { ScreenRead } from '../send/screenRead'

const flushed = (m: TerminalMirror): Promise<void> => new Promise((done) => m.flush(done))

function screenOf(m: TerminalMirror): ScreenRead {
  const s = m.readScreen()
  if (s === null) throw new Error('readScreen returned null')
  return s
}

describe('TerminalMirror.readScreen', () => {
  it('gives each cell its character and dim flag, and the cursor after the text', async () => {
    const m = createTerminalMirror(20, 4, 10)
    m.write('\x1b[2mdim\x1b[0m ok')
    await flushed(m)
    const s = screenOf(m)
    expect(s.cols).toBe(20)
    expect(s.rows).toHaveLength(4)
    expect(s.rows[0]?.slice(0, 6)).toEqual([
      { ch: 'd', dim: true },
      { ch: 'i', dim: true },
      { ch: 'm', dim: true },
      { ch: ' ', dim: false },
      { ch: 'o', dim: false },
      { ch: 'k', dim: false }
    ])
    expect(s.rows[0]).toHaveLength(20)
    expect(s.rows[1]?.[0]).toEqual({ ch: ' ', dim: false }) // an empty cell reads as a space
    expect({ row: s.cursorRow, col: s.cursorCol, hidden: s.cursorHidden }).toEqual({
      row: 0,
      col: 6,
      hidden: false
    })
    m.dispose()
  })

  it('reports a hidden cursor (DECTCEM) and a shown one again', async () => {
    const m = createTerminalMirror(20, 4, 10)
    m.write('\x1b[?25l')
    await flushed(m)
    expect(m.readScreen()?.cursorHidden).toBe(true)
    m.write('\x1b[?25h')
    await flushed(m)
    expect(m.readScreen()?.cursorHidden).toBe(false)
    m.dispose()
  })

  it('reads the viewport, not the scrollback, once lines scroll off', async () => {
    const m = createTerminalMirror(10, 3, 10)
    m.write('one\r\ntwo\r\nthree\r\nfour')
    await flushed(m)
    const s = m.readScreen()
    const text = s?.rows.map((r) =>
      r
        .map((c) => c.ch)
        .join('')
        .trimEnd()
    )
    expect(text).toEqual(['two', 'three', 'four'])
    expect(s?.cursorRow).toBe(2)
    m.dispose()
  })

  it('is null after dispose', () => {
    const m = createTerminalMirror(20, 4, 10)
    m.dispose()
    expect(m.readScreen()).toBeNull()
  })
})
