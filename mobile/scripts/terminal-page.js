// The script of `assets/terminal.html`, bundled by build-terminal-html.mjs. It runs inside the
// WebView: one xterm.js terminal that fills the page. It posts `ready`, `resize`, `data` and
// `unavailable` to React Native (checked by `src/terminal/bridge.ts`) and answers `window.__cw.*`
// calls (`pageScript` in bridge.ts). It never parses a frame and never sees a token: only terminal
// bytes.
import { Terminal } from '@xterm/xterm'
import { gridFor, measureThenFit } from './terminal-grid.js'

const FONT_SIZE = 12.5
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message))

// The factory 8b's foundation page exposed; this page is its one caller (build-terminal-html.test.ts
// still looks for the name in the bundle).
window.createTerminal = (element, options) => {
  const created = new Terminal(options)
  created.open(element)
  return created
}

const terminal = window.createTerminal(document.getElementById('terminal'), {
  fontSize: FONT_SIZE,
  fontFamily: 'monospace',
  cursorBlink: false,
  scrollback: 2000,
  disableStdin: true // input is off until the connection is up (`enabled`)
})

/** xterm's cell size in CSS px: its renderer knows it once the first frames are drawn. */
function cellSize() {
  const cell = terminal._core?._renderService?.dimensions?.css?.cell
  return { width: cell?.width ?? 0, height: cell?.height ?? 0 }
}

let last = { cols: 0, rows: 0 }
const measure = () => {
  const cell = cellSize()
  return gridFor(window.innerWidth, window.innerHeight, cell.width, cell.height)
}

// A size is posted only once the cell size is known (never a made-up one: the desktop's pty follows
// it), and only when it changed.
function announce(type, grid) {
  if (grid.cols === last.cols && grid.rows === last.rows) return
  last = grid
  terminal.resize(grid.cols, grid.rows)
  post({ type, cols: grid.cols, rows: grid.rows })
}

terminal.onData((data) => post({ type: 'data', data }))
window.addEventListener('resize', () => {
  const grid = measure()
  if (grid !== null) announce('resize', grid)
})

// The renderer measures its cells on its first frames: wait for them, a bounded number of frames,
// then say so (`unavailable`) instead of guessing.
measureThenFit({
  measure,
  schedule: (step) => window.requestAnimationFrame(step),
  onGrid: (grid) => announce('ready', grid),
  onUnavailable: () => post({ type: 'unavailable' })
})

window.__cw = {
  write: ({ data }) => terminal.write(data),
  snapshot: ({ data }) => {
    terminal.reset()
    terminal.write(data)
  },
  enabled: ({ value }) => {
    terminal.options.disableStdin = !value
  },
  resize: ({ cols, rows }) => {
    last = { cols, rows }
    terminal.resize(cols, rows)
  },
  colors: ({ background, foreground }) => {
    terminal.options.theme = { background, foreground }
    document.body.style.background = background
  }
}
