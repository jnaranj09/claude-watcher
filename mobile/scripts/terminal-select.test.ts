import { describe, expect, it } from 'vitest'
import {
  cellAt,
  dragRange,
  loupeCells,
  loupePlace,
  MOVE_SLOP_PX,
  selectByTouch,
  selectionSpan,
  wordAt
} from './terminal-select.js'

describe('cellAt', () => {
  const base = { rect: { left: 0, top: 10 }, cellWidth: 8, cellHeight: 16, cols: 40, rows: 20 }

  it('turns a point into a buffer cell, adding the rows scrolled off the top', () => {
    expect(cellAt({ ...base, x: 17, y: 10 + 33, viewportY: 100 })).toEqual({ col: 2, row: 102 })
  })

  it('clamps a point outside the screen to its edge', () => {
    expect(cellAt({ ...base, x: -5, y: 9999, viewportY: 0 })).toEqual({ col: 0, row: 19 })
  })
})

describe('wordAt', () => {
  it('finds the run of non-blank characters around the column', () => {
    expect(wordAt('git status --short', 6)).toEqual({ start: 4, end: 9 })
  })

  it('selects just the one cell on a blank', () => {
    expect(wordAt('a  b', 1)).toEqual({ start: 1, end: 1 })
  })

  it('stops at the end of the line', () => {
    expect(wordAt('path/to/file', 0)).toEqual({ start: 0, end: 11 })
  })
})

describe('selectionSpan', () => {
  it('counts every cell from the first to the last, across rows', () => {
    expect(selectionSpan({ col: 38, row: 5 }, { col: 1, row: 6 }, 40)).toEqual({
      col: 38,
      row: 5,
      length: 4
    })
  })

  it('takes the two ends in either order', () => {
    expect(selectionSpan({ col: 4, row: 2 }, { col: 1, row: 2 }, 40)).toEqual({
      col: 1,
      row: 2,
      length: 4
    })
  })
})

describe('dragRange', () => {
  const anchor = { start: { col: 4, row: 3 }, end: { col: 9, row: 3 } }

  it('grows forward from the word when the finger is after it', () => {
    expect(dragRange(anchor, { col: 2, row: 5 })).toEqual({
      from: anchor.start,
      to: { col: 2, row: 5 }
    })
  })

  it('grows backward from the word when the finger is before it', () => {
    expect(dragRange(anchor, { col: 0, row: 1 })).toEqual({
      from: { col: 0, row: 1 },
      to: anchor.end
    })
  })

  it('keeps the word while the finger is inside it', () => {
    expect(dragRange(anchor, { col: 6, row: 3 })).toEqual({ from: anchor.start, to: anchor.end })
  })
})

describe('loupeCells', () => {
  const range = { from: { col: 4, row: 2 }, to: { col: 8, row: 2 } }

  it('shows the cells around the finger, marking the selected ones and the finger', () => {
    const cells = loupeCells({ text: 'say hello world', row: 2, col: 6, range, cols: 40, width: 5 })
    expect(cells.map((c) => c.ch).join('')).toBe('hello')
    expect(cells.map((c) => c.selected)).toEqual([true, true, true, true, true])
    expect(cells.findIndex((c) => c.finger)).toBe(2)
  })

  it('keeps the window inside the line at its start, with the finger off centre', () => {
    const cells = loupeCells({ text: 'say hello world', row: 2, col: 0, range, cols: 40, width: 5 })
    expect(cells.map((c) => c.ch).join('')).toBe('say h')
    expect(cells.findIndex((c) => c.finger)).toBe(0)
    expect(cells.map((c) => c.selected)).toEqual([false, false, false, false, true])
  })

  it('fills cells past the end of the text with blanks', () => {
    const cells = loupeCells({ text: 'ab', row: 0, col: 1, range, cols: 4, width: 4 })
    expect(cells.map((c) => c.ch).join('')).toBe('ab  ')
  })

  it('marks a whole middle row of a selection that spans three rows', () => {
    const tall = { from: { col: 30, row: 1 }, to: { col: 2, row: 3 } }
    const cells = loupeCells({ text: 'abcdef', row: 2, col: 2, range: tall, cols: 40, width: 3 })
    expect(cells.every((c) => c.selected)).toBe(true)
  })
})

describe('loupePlace', () => {
  const box = { width: 100, height: 40, gap: 8, viewWidth: 300 }

  it('sits above the finger, centred on it', () => {
    expect(loupePlace({ ...box, x: 150, cellTop: 200, cellHeight: 16 })).toEqual({
      left: 100,
      top: 152
    })
  })

  it('goes below the row when there is no room above', () => {
    expect(loupePlace({ ...box, x: 150, cellTop: 10, cellHeight: 16 })).toEqual({
      left: 100,
      top: 34
    })
  })

  it('stays inside the screen at the edges', () => {
    expect(loupePlace({ ...box, x: 5, cellTop: 200, cellHeight: 16 }).left).toBe(0)
    expect(loupePlace({ ...box, x: 295, cellTop: 200, cellHeight: 16 }).left).toBe(200)
  })
})

/** A stand-in element and terminal: listeners in order, a hand-run timer, a recorded selection. */
function rig() {
  type Listener = (e: FakeTouch) => void
  const listeners = new Map<string, Listener[]>()
  const element = {
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn])
    }
  }
  class FakeTouch {
    stopped = false
    defaultPrevented = false
    constructor(
      readonly type: string,
      readonly touches: { clientX: number; clientY: number }[] = []
    ) {}
    preventDefault(): void {
      this.defaultPrevented = true
    }
    stopImmediatePropagation(): void {
      this.stopped = true
    }
  }
  let pending: (() => void) | null = null
  const selections: [number, number, number][] = []
  const changes: string[] = []
  let selected = ''
  const scrollSaw: string[] = []
  const loupe: string[] = []
  selectByTouch({
    element,
    cols: () => 40,
    // One cell per 10 px, no scrollback.
    cell: (x: number, y: number) => ({ col: Math.floor(x / 10), row: Math.floor(y / 10) }),
    lineText: () => 'say hello world',
    select: (col: number, row: number, length: number) => {
      selections.push([col, row, length])
      selected = `text@${col},${row}+${length}`
    },
    clear: () => {
      selected = ''
    },
    text: () => selected,
    hasSelection: () => selected !== '',
    onChange: (t: string) => changes.push(t),
    loupe: {
      show: (at: { col: number; row: number }) => loupe.push(`show ${at.col},${at.row}`),
      hide: () => loupe.push('hide')
    },
    timers: {
      set: (fn: () => void) => {
        pending = fn
        return 1
      },
      clear: () => {
        pending = null
      }
    }
  })
  // The scroll listener registered after it, as in the page.
  element.addEventListener('touchmove', (e) => scrollSaw.push(e.type))
  const dispatch = (e: FakeTouch): FakeTouch => {
    for (const fn of listeners.get(e.type) ?? []) if (!e.stopped) fn(e)
    return e
  }
  const at = (x: number, y: number) => [{ clientX: x, clientY: y }]
  const fireTimer = (): void => {
    const fn = pending
    pending = null
    fn?.()
  }
  return {
    FakeTouch,
    dispatch,
    at,
    fireTimer,
    selections,
    changes,
    scrollSaw,
    loupe,
    hasTimer: () => pending !== null
  }
}

describe('selectByTouch', () => {
  it('selects the word under a long-press and hands its text over on lift', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5))) // col 6: "hello" is cols 4–8
    r.fireTimer()
    expect(r.selections).toEqual([[4, 0, 5]])
    const lift = r.dispatch(new r.FakeTouch('touchend'))
    expect(lift.defaultPrevented).toBe(true) // the lift does not open the keyboard
    expect(r.changes).toEqual(['text@4,0+5'])
  })

  it('extends the selection with the drag after the long-press, and the drag does not scroll', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.fireTimer()
    const move = r.dispatch(new r.FakeTouch('touchmove', r.at(25, 25))) // col 2, row 2
    expect(move.defaultPrevented).toBe(true)
    expect(r.scrollSaw).toEqual([])
    expect(r.selections.at(-1)).toEqual([4, 0, 2 * 40 + 2 - 4 + 1])
  })

  it('leaves a drag that starts at once to the scroll, with no selection', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.dispatch(new r.FakeTouch('touchmove', r.at(65, 5 + MOVE_SLOP_PX + 1)))
    expect(r.hasTimer()).toBe(false)
    expect(r.scrollSaw).toEqual(['touchmove'])
    expect(r.selections).toEqual([])
  })

  it('keeps a finger that moves less than the slop a long-press', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.dispatch(new r.FakeTouch('touchmove', r.at(65 + MOVE_SLOP_PX - 1, 5)))
    expect(r.hasTimer()).toBe(true)
  })

  it('clears the selection on a later tap and says so', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.fireTimer()
    r.dispatch(new r.FakeTouch('touchend'))
    r.dispatch(new r.FakeTouch('touchstart', r.at(5, 5)))
    r.dispatch(new r.FakeTouch('touchend'))
    expect(r.changes).toEqual(['text@4,0+5', ''])
  })

  it('swallows the long-press menu, so xterm does not move its input field under the finger', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.fireTimer()
    const menu = r.dispatch(new r.FakeTouch('contextmenu'))
    expect(menu.defaultPrevented).toBe(true)
    expect(menu.stopped).toBe(true)
  })

  it('shows the loupe at the finger from the long-press, follows the drag and hides on lift', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.fireTimer()
    r.dispatch(new r.FakeTouch('touchmove', r.at(25, 25)))
    r.dispatch(new r.FakeTouch('touchend'))
    expect(r.loupe).toEqual(['show 6,0', 'show 2,2', 'hide'])
  })

  it('ends a selection the system cancels, hiding the loupe and handing the text over', () => {
    const r = rig()
    r.dispatch(new r.FakeTouch('touchstart', r.at(65, 5)))
    r.fireTimer()
    r.dispatch(new r.FakeTouch('touchcancel'))
    expect(r.loupe.at(-1)).toBe('hide')
    expect(r.changes).toEqual(['text@4,0+5'])
  })
})
