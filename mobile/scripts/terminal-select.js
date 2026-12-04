// Text selection by touch for the terminal page. xterm selects with the mouse only, and a finger
// drag already scrolls (`terminal-scroll.js`), so a long-press starts a selection: it selects the
// word under the finger, and the drag that follows (before the finger lifts) moves the end instead
// of scrolling. xterm draws and keeps the selection (`terminal.select`); the text goes to React
// Native, which shows Copy. A tap clears it. While the finger is down, a loupe above it shows the
// line under it larger (the finger hides the cells it selects). Pure parts tested in terminal-select.test.ts;
// `terminal-page.js` wires it.

/** How long a still finger must stay down to start a selection. */
export const LONG_PRESS_MS = 450
/** A finger that moves farther than this before the long-press is a scroll, not a selection. */
export const MOVE_SLOP_PX = 10

/** The cell under a point, clamped to the screen. `viewportY` turns the screen row into a buffer row. */
export function cellAt({ x, y, rect, cellWidth, cellHeight, cols, rows, viewportY }) {
  if (!(cellWidth > 0) || !(cellHeight > 0)) return { col: 0, row: viewportY }
  const clamp = (value, max) => Math.max(0, Math.min(max, value))
  const col = clamp(Math.floor((x - rect.left) / cellWidth), cols - 1)
  const row = clamp(Math.floor((y - rect.top) / cellHeight), rows - 1)
  return { col, row: row + viewportY }
}

/** The word around `col` in a line: the run of non-blank characters, or the one blank cell. */
export function wordAt(text, col) {
  const blank = (c) => c === undefined || c === ' '
  if (blank(text[col])) return { start: col, end: col }
  let start = col
  let end = col
  while (start > 0 && !blank(text[start - 1])) start--
  while (!blank(text[end + 1])) end++
  return { start, end }
}

const before = (a, b) => a.row < b.row || (a.row === b.row && a.col < b.col)

/** `terminal.select` arguments for the cells from `a` to `b`, both included, in either order. */
export function selectionSpan(a, b, cols) {
  const [from, to] = before(b, a) ? [b, a] : [a, b]
  return {
    col: from.col,
    row: from.row,
    length: (to.row - from.row) * cols + to.col - from.col + 1
  }
}

/**
 * The cells to select while the finger is at `head`: from the long-pressed word (`anchor`) out to
 * the finger, on whichever side the finger is.
 */
export function dragRange(anchor, head) {
  if (before(head, anchor.start)) return { from: head, to: anchor.end }
  if (before(anchor.end, head)) return { from: anchor.start, to: head }
  return { from: anchor.start, to: anchor.end }
}

const inRange = (cell, { from, to }) => !before(cell, from) && !before(to, cell)

/**
 * The loupe's cells: `width` cells of the line around the finger's column, kept inside the line
 * (so the finger is off centre near an edge), each with its character (a blank past the text),
 * whether it is selected, and whether the finger is on it.
 */
export function loupeCells({ text, row, col, range, cols, width }) {
  const first = Math.max(0, Math.min(col - Math.floor(width / 2), cols - width))
  return Array.from({ length: width }, (_, i) => {
    const at = { col: first + i, row }
    return { ch: text[at.col] ?? ' ', selected: inRange(at, range), finger: at.col === col }
  })
}

/**
 * Where the loupe box goes: centred over the finger and `gap` above its row, or below the row
 * when there is no room above; always inside the screen's width.
 */
export function loupePlace({ x, cellTop, cellHeight, width, height, gap, viewWidth }) {
  const left = Math.max(0, Math.min(x - width / 2, viewWidth - width))
  const above = cellTop - height - gap
  return { left, top: above >= 0 ? above : cellTop + cellHeight + gap }
}

/**
 * Wire it. Register it on `element` BEFORE `scrollByTouch`: while selecting, it stops the
 * `touchmove`, so the scroll listener never sees it.
 * - `cell(x, y)` → `{ col, row }` (buffer row); `lineText(row)` → the line's text;
 * - `select(col, row, length)`, `clear()`, `text()`, `hasSelection()`: the terminal's selection;
 * - `onChange(text)`: the selected text after a selection ends, `''` once it is cleared;
 * - `loupe`: `{ show(finger, range, x, y), hide() }`, the box over the finger while selecting;
 * - `timers`: `{ set, clear }` (the page passes `setTimeout` and `clearTimeout`).
 */
export function selectByTouch({
  element,
  cols,
  cell,
  lineText,
  select,
  clear,
  text,
  hasSelection,
  onChange,
  loupe,
  timers
}) {
  let start = null
  let timer = null
  let selecting = false
  let anchor = null
  // Set by a long-press until the next touchstart: the lift and the long-press menu are swallowed.
  let pressed = false

  const stopTimer = () => {
    if (timer !== null) timers.clear(timer)
    timer = null
  }
  const apply = (range, finger, x, y) => {
    const span = selectionSpan(range.from, range.to, cols())
    select(span.col, span.row, span.length)
    loupe.show(finger, range, x, y)
  }
  // The finger left: the selection is done, its text goes to React Native.
  const finish = () => {
    selecting = false
    loupe.hide()
    onChange(text())
  }

  element.addEventListener(
    'touchstart',
    (event) => {
      stopTimer()
      pressed = false
      if (event.touches.length !== 1) return
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY }
      timer = timers.set(() => {
        timer = null
        selecting = true
        pressed = true
        const at = cell(start.x, start.y)
        const word = wordAt(lineText(at.row), at.col)
        anchor = { start: { col: word.start, row: at.row }, end: { col: word.end, row: at.row } }
        apply({ from: anchor.start, to: anchor.end }, at, start.x, start.y)
      }, LONG_PRESS_MS)
    },
    { passive: true }
  )
  element.addEventListener(
    'touchmove',
    (event) => {
      if (selecting) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const touch = event.touches[0]
        if (touch === undefined) return
        const head = cell(touch.clientX, touch.clientY)
        apply(dragRange(anchor, head), head, touch.clientX, touch.clientY)
        return
      }
      const touch = event.touches[0]
      if (timer !== null && touch !== undefined && start !== null) {
        const moved = Math.hypot(touch.clientX - start.x, touch.clientY - start.y)
        if (moved > MOVE_SLOP_PX) stopTimer()
      }
    },
    { passive: false }
  )
  element.addEventListener('touchend', (event) => {
    stopTimer()
    if (selecting) {
      event.preventDefault() // no click: the lift must not open the keyboard
      finish()
      return
    }
    if (!pressed && hasSelection()) {
      clear()
      onChange('')
    }
  })
  // The system took the touch (a gesture, a dialog): end the selection as a lift would.
  element.addEventListener('touchcancel', () => {
    stopTimer()
    if (selecting) finish()
  })
  // A long-press opens the WebView's menu, and xterm moves its input field under the finger for it.
  element.addEventListener(
    'contextmenu',
    (event) => {
      if (!pressed && !selecting) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true
  )
}
