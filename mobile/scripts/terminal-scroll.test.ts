import { describe, expect, it } from 'vitest'
import { dragToLines, scrollByTouch } from './terminal-scroll.js'

describe('dragToLines', () => {
  it('turns a drag into whole lines and keeps the rest for the next step', () => {
    expect(dragToLines(40, 0, 16)).toEqual({ lines: 2, carry: 8 })
    expect(dragToLines(8, 8, 16)).toEqual({ lines: 1, carry: 0 })
  })

  it('scrolls back toward older output when the finger moves down', () => {
    expect(dragToLines(-33, 0, 16)).toEqual({ lines: -2, carry: -1 })
  })

  it('does not scroll while the cell size is unknown', () => {
    expect(dragToLines(100, 0, 0)).toEqual({ lines: 0, carry: 0 })
  })
})

function rig() {
  const listeners = new Map<string, (e: unknown) => void>()
  const element = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn)
  }
  const scrolled: number[] = []
  scrollByTouch({ element, cellHeight: () => 16, scrollLines: (n: number) => scrolled.push(n) })
  const touch = (type: string, y: number) => {
    const event = {
      touches: [{ clientY: y }],
      prevented: false,
      preventDefault() {
        this.prevented = true
      }
    }
    listeners.get(type)?.(event)
    return event
  }
  return { scrolled, touch, end: () => listeners.get('touchend')?.({}) }
}

describe('scrollByTouch', () => {
  it('scrolls the terminal by lines while one finger drags', () => {
    const r = rig()
    r.touch('touchstart', 300)
    const move = r.touch('touchmove', 260)
    r.end()
    expect(r.scrolled).toEqual([2])
    expect(move.prevented).toBe(true)
  })

  it('leaves a tap alone, so it still opens the keyboard', () => {
    const r = rig()
    r.touch('touchstart', 300)
    const move = r.touch('touchmove', 296)
    r.end()
    expect(r.scrolled).toEqual([])
    expect(move.prevented).toBe(false)
  })
})
