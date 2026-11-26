// Spec 2026-11-25 §3 — the screen mirror: a headless xterm that every pty chunk is written to, so
// a sink attached later (a reloaded window, a phone) starts from the exact current screen.
import { describe, it, expect } from 'vitest'
import { Terminal } from '@xterm/headless'
import { createTerminalMirror } from './terminalMirror'

/** Replay a snapshot into a fresh terminal of the given size and return its visible rows. */
async function replay(snapshot: string, cols: number, rows: number): Promise<string[]> {
  const t = new Terminal({ cols, rows, scrollback: 1000, allowProposedApi: true })
  await new Promise<void>((done) => t.write(snapshot, done))
  const buf = t.buffer.active
  const out: string[] = []
  for (let y = 0; y < rows; y++) out.push(buf.getLine(buf.baseY + y)?.translateToString(true) ?? '')
  t.dispose()
  return out
}

const flushed = (m: ReturnType<typeof createTerminalMirror>): Promise<void> =>
  new Promise((done) => m.flush(done))

describe('terminalMirror', () => {
  it('a snapshot replayed into a fresh terminal shows the same screen, colours included', async () => {
    const m = createTerminalMirror(40, 5, 100)
    m.write('first line\r\n\x1b[31mred text\x1b[0m\r\n> prompt')
    await flushed(m)
    const snap = m.serialize()
    expect(snap).toContain('\x1b[31m') // the colour survives, not only the glyphs
    const rows = await replay(snap, 40, 5)
    expect(rows.slice(0, 3)).toEqual(['first line', 'red text', '> prompt'])
    m.dispose()
  })

  it('flush runs its callback only after every earlier write is parsed', async () => {
    const m = createTerminalMirror(40, 5, 100)
    const seen: string[] = []
    m.write('a\r\n')
    m.write('b\r\n')
    m.flush(() => seen.push(m.serialize()))
    expect(seen).toEqual([]) // not run synchronously
    await flushed(m)
    expect(seen).toHaveLength(1)
    expect(await replay(seen[0] ?? '', 40, 5)).toEqual(expect.arrayContaining(['a', 'b']))
    m.dispose()
  })

  it('resize reflows: a long line wraps at the new width in the snapshot', async () => {
    const m = createTerminalMirror(100, 10, 100)
    m.write(`${'x'.repeat(100)}\r\nnext`)
    await flushed(m)
    m.resize(50, 10)
    await flushed(m)
    const rows = await replay(m.serialize(), 50, 10)
    expect(rows.filter((r) => r === 'x'.repeat(50))).toHaveLength(2)
    m.dispose()
  })

  it('a resize lands AFTER the writes before it: earlier bytes are parsed at the size they were printed for', async () => {
    const m = createTerminalMirror(100, 5, 100)
    // 70 chars, back 30, erase to the end of the line: 40 chars are left on a 100-column line.
    m.write(`${'a'.repeat(70)}\x1b[30D\x1b[K\r\nnext`)
    m.resize(50, 5) // called at once, while the write is still queued
    await flushed(m)
    const rows = await replay(m.serialize(), 50, 5)
    // Resized first, the 70 chars would wrap at 50 and the 30-back would erase all of row 1.
    expect(rows.slice(0, 2)).toEqual(['a'.repeat(40), 'next'])
    m.dispose()
  })

  it('keeps at most `scrollback` lines above the screen', async () => {
    const m = createTerminalMirror(20, 5, 10)
    for (let i = 0; i < 200; i++) m.write(`line ${i}\r\n`)
    await flushed(m)
    const snap = m.serialize()
    expect(snap).toContain('line 199')
    expect(snap).not.toContain('line 100\r')
    // 10 scrollback lines + the 5 screen rows: the oldest kept line is about line 190.
    expect(snap).toContain('line 190')
    expect(snap).not.toContain('line 150')
    m.dispose()
  })

  it('after dispose, write, resize, flush and serialize are harmless no-ops', async () => {
    const m = createTerminalMirror(20, 5, 10)
    m.dispose()
    expect(() => {
      m.write('x')
      m.resize(10, 3)
    }).not.toThrow()
    expect(m.serialize()).toBe('')
    let called = false
    m.flush(() => {
      called = true
    })
    expect(called).toBe(true) // a flush after dispose still answers: an attach must never hang
  })

  it('a hidden cursor stays hidden in the snapshot, and a shown one is not touched', async () => {
    const m = createTerminalMirror(20, 5, 10)
    m.write('prompt\x1b[?25l')
    await flushed(m)
    expect(m.serialize().endsWith('\x1b[?25l')).toBe(true)
    m.write('\x1b[?25h')
    await flushed(m)
    expect(m.serialize()).not.toContain('\x1b[?25l')
    m.write('\x1b[?25l\x1bc') // a full reset shows the cursor again
    await flushed(m)
    expect(m.serialize()).not.toContain('\x1b[?25l')
    m.dispose()
  })

  it('a write xterm refuses is logged by code and never thrown', () => {
    const logs: string[] = []
    const m = createTerminalMirror(20, 5, 10, (line) => logs.push(line))
    const big = 'x'.repeat(30 * 1024 * 1024)
    expect(() => {
      for (let i = 0; i < 4; i++) m.write(big) // past the 50 MB pending limit
    }).not.toThrow()
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.every((l) => l === '[claude-watcher][term] code=mirror_write_failed')).toBe(true)
    m.dispose()
  })
})
