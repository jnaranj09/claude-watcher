// The script of `assets/terminal.html`, bundled by build-terminal-html.mjs. It runs inside the
// WebView: one xterm.js terminal that fills the page. It posts `ready`, `resize`, `data`,
// `selection` and `unavailable` to React Native (checked by `src/terminal/bridge.ts`) and answers `window.__cw.*`
// calls (`pageScript` in bridge.ts). It never parses a frame and never sees a token: only terminal
// bytes. The soft keyboard's text goes through `terminal-input.js` (xterm's own Android path
// repeats the line when a suggestion is picked); a finger drag scrolls (`terminal-scroll.js`); a
// long-press selects text (`terminal-select.js`).
import { Terminal } from '@xterm/xterm'
import { gridFor, measureThenFit } from './terminal-grid.js'
import { takeKeyboardText } from './terminal-input.js'
import { scrollByTouch } from './terminal-scroll.js'
import { cellAt, loupeCells, loupePlace, selectByTouch } from './terminal-select.js'

const FONT_SIZE = 12.5
/** The loupe shows this many cells of the line, at this many times the terminal's font size. */
const LOUPE_CELLS = 13
const LOUPE_SCALE = 2
/** Space between the loupe and the finger's row, in CSS px. */
const LOUPE_GAP = 24
const post = (message) => window.ReactNativeWebView.postMessage(JSON.stringify(message))

// The factory 8b's foundation page exposed; this page is its one caller (build-terminal-html.test.ts
// still looks for the name in the bundle).
window.createTerminal = (element, options) => {
  const created = new Terminal(options)
  created.open(element)
  return created
}

const host = document.getElementById('terminal')
const terminal = window.createTerminal(host, {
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

const postData = (data) => post({ type: 'data', data })
terminal.onData(postData)
// Same gate as xterm's own input: nothing is sent while input is off (`enabled`).
takeKeyboardText({
  doc: document,
  textarea: terminal.textarea,
  send: (data) => {
    if (!terminal.options.disableStdin) postData(data)
  }
})
const lineText = (row) => terminal.buffer.active.getLine(row)?.translateToString(false) ?? ''

// The theme's colours, kept for the loupe (`__cw.colors` sets them).
let theme = { background: '', foreground: '', selection: '' }

// The loupe: the line under the finger, larger, while a selection is made (the finger hides it).
const loupeBox = document.createElement('div')
Object.assign(loupeBox.style, {
  position: 'fixed',
  display: 'none',
  pointerEvents: 'none',
  zIndex: '10',
  fontFamily: 'monospace',
  fontSize: `${FONT_SIZE * LOUPE_SCALE}px`,
  lineHeight: '1.3',
  whiteSpace: 'pre',
  padding: '6px 8px',
  borderRadius: '12px',
  boxShadow: '0 2px 10px rgba(0, 0, 0, 0.45)'
})
document.body.appendChild(loupeBox)

function showLoupe(finger, range, x) {
  const cells = loupeCells({
    text: lineText(finger.row),
    row: finger.row,
    col: finger.col,
    range,
    cols: terminal.cols,
    width: Math.min(LOUPE_CELLS, terminal.cols)
  })
  loupeBox.replaceChildren(
    ...cells.map((c) => {
      const span = document.createElement('span')
      span.textContent = c.ch
      if (c.selected) span.style.background = theme.selection
      // The finger's cell: underlined, so the exact end of the selection shows.
      if (c.finger) span.style.boxShadow = `inset 0 -3px 0 ${theme.foreground}`
      return span
    })
  )
  Object.assign(loupeBox.style, {
    display: 'block',
    background: theme.background,
    color: theme.foreground,
    border: `1px solid ${theme.selection}`
  })
  const cellHeight = cellSize().height
  const place = loupePlace({
    x,
    cellTop:
      host.getBoundingClientRect().top +
      (finger.row - terminal.buffer.active.viewportY) * cellHeight,
    cellHeight,
    width: loupeBox.offsetWidth,
    height: loupeBox.offsetHeight,
    gap: LOUPE_GAP,
    viewWidth: window.innerWidth
  })
  loupeBox.style.left = `${place.left}px`
  loupeBox.style.top = `${place.top}px`
}

// Before scrollByTouch: while a selection is dragged, it keeps the drag from scrolling.
selectByTouch({
  element: host,
  cols: () => terminal.cols,
  cell: (x, y) => {
    const size = cellSize()
    return cellAt({
      x,
      y,
      rect: host.getBoundingClientRect(),
      cellWidth: size.width,
      cellHeight: size.height,
      cols: terminal.cols,
      rows: terminal.rows,
      viewportY: terminal.buffer.active.viewportY
    })
  },
  lineText,
  select: (col, row, length) => terminal.select(col, row, length),
  clear: () => terminal.clearSelection(),
  text: () => terminal.getSelection(),
  hasSelection: () => terminal.hasSelection(),
  onChange: (text) => post({ type: 'selection', text }),
  loupe: {
    show: showLoupe,
    hide: () => {
      loupeBox.style.display = 'none'
    }
  },
  timers: { set: (fn, ms) => window.setTimeout(fn, ms), clear: (id) => window.clearTimeout(id) }
})
scrollByTouch({
  element: host,
  cellHeight: () => cellSize().height,
  scrollLines: (lines) => terminal.scrollLines(lines)
})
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
  clearSelection: () => terminal.clearSelection(),
  // The Chat view covers the terminal: the page lets go of focus, so the soft keyboard it held closes.
  blur: () => terminal.blur(),
  colors: ({ background, foreground, selection }) => {
    theme = { background, foreground, selection }
    // The same highlight with and without focus: the page rarely has focus while selecting.
    terminal.options.theme = {
      background,
      foreground,
      selectionBackground: selection,
      selectionInactiveBackground: selection
    }
    document.body.style.background = background
  }
}
