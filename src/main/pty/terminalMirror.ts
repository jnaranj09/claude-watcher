// Spec 2026-11-25 §3 — the SCREEN MIRROR of one pty: a headless xterm (`@xterm/headless`) that every
// pty chunk is written to, in main. A sink that attaches later (a reloaded window, a phone) gets
// `serialize()` (`@xterm/addon-serialize`) as its first message and so starts from the exact current
// screen, never from a replay of raw bytes that could begin inside an escape sequence (spec
// Alternative G). Pure: no pty, no port, no Electron.
//
// `write` is asynchronous inside xterm: the parser works through a queue. `flush(cb)` is a write of
// the empty string with a callback, so `cb` runs once every earlier write is parsed: only then is
// `serialize()` the screen as of that moment (the snapshot invariant, §3).
import { Terminal } from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import type { ScreenCell, ScreenRead } from '../send/screenRead'

/** Lines kept above the screen. Spec Constants: 1,000, lowered to 500 by the step 4 measurement
 *  (10 mirrors at 1,000 lines cost about 50 MB of RSS, the ceiling; at 500, about 28 MB). */
export const MIRROR_SCROLLBACK = 500

export interface TerminalMirror {
  /** Feed one pty chunk to the parser (async inside xterm; see `flush`). No-op after `dispose`. */
  write(data: string): void
  /** Resize the mirror's screen, in order with the writes: it takes effect once every earlier
   *  `write` is parsed, and xterm reflows what it holds. No-op after `dispose`. */
  resize(cols: number, rows: number): void
  /** Call `cb` once every earlier `write` is parsed. After `dispose` it calls `cb` at once, so a
   *  waiting attach never hangs. */
  flush(cb: () => void): void
  /** The current screen and scrollback as bytes a terminal of the same size can replay. `''` after
   *  `dispose`. Call it from a `flush` callback. */
  serialize(): string
  /** The viewport of the active buffer as cells (character + dim flag), the cursor and whether it
   *  is hidden: what the guarded send's input-line reader (spec 2026-12-21) and the phone's
   *  activity signs read. `null` after
   *  `dispose`. Call it from a `flush` callback. */
  readScreen(): ScreenRead | null
  /** Free the parser. Idempotent. */
  dispose(): void
}

/** A mirror of `cols`×`rows` that keeps `scrollback` lines above the screen. `log` takes a code
 *  line only, never pty content. */
export function createTerminalMirror(
  cols: number,
  rows: number,
  scrollback: number,
  log: (line: string) => void = (line) => console.warn(line)
): TerminalMirror {
  const term = new Terminal({ cols, rows, scrollback, allowProposedApi: true })
  const serializer = new SerializeAddon()
  term.loadAddon(serializer) // term.dispose() disposes the addon too
  let disposed = false
  // The serializer does not carry DECTCEM (cursor visible), so track it: `CSI ? 25 l` hides, `h` or
  // a full reset (`ESC c`) shows. The handlers return false so xterm still applies the sequence.
  let cursorHidden = false
  term.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
    if (params.includes(25)) cursorHidden = true
    return false
  })
  term.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => {
    if (params.includes(25)) cursorHidden = false
    return false
  })
  term.parser.registerEscHandler({ final: 'c' }, () => {
    cursorHidden = false
    return false
  })

  return {
    write(data) {
      if (disposed) return
      try {
        term.write(data)
      } catch {
        // xterm refuses a write once more than 50 MB waits to be parsed: this chunk is lost to the
        // mirror, and must never escape into the pty's data listener.
        log('[claude-watcher][term] code=mirror_write_failed')
      }
    },
    resize(c, r) {
      // Queued behind the writes already waiting: xterm parses them later, and they were printed
      // for the old size. A resize applied at once would parse them at the new one.
      if (!disposed) term.write('', () => !disposed && term.resize(c, r))
    },
    flush(cb) {
      if (disposed) cb()
      else term.write('', cb)
    },
    serialize() {
      if (disposed) return ''
      return serializer.serialize() + (cursorHidden ? '\x1b[?25l' : '')
    },
    readScreen() {
      if (disposed) return null
      const buffer = term.buffer.active
      const rows: ScreenCell[][] = []
      for (let y = 0; y < term.rows; y++) {
        const line = buffer.getLine(buffer.viewportY + y)
        const row: ScreenCell[] = []
        for (let x = 0; x < term.cols; x++) {
          const cell = line?.getCell(x)
          // An empty cell reads as a space; the second column of a wide character (width 0) as ''.
          const ch = cell === undefined ? ' ' : cell.getWidth() === 0 ? '' : cell.getChars() || ' '
          row.push({ ch, dim: (cell?.isDim() ?? 0) !== 0 })
        }
        rows.push(row)
      }
      return {
        rows,
        // `cursorY` counts from the bottom page (`baseY`); the rows count from `viewportY`.
        cursorRow: buffer.baseY + buffer.cursorY - buffer.viewportY,
        cursorCol: buffer.cursorX,
        cursorHidden,
        cols: term.cols
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      term.dispose()
    }
  }
}
