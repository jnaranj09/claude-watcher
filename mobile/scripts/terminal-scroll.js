// Touch scrolling for the terminal page. xterm 6 has no touch scrolling of its own (its viewport
// only listens to the mouse wheel), so a finger drag would do nothing. Pure step tested in
// terminal-scroll.test.ts; `terminal-page.js` wires it.

/**
 * A drag of `dyPx` (finger moved up = positive) plus the pixels left over from the last step, as
 * whole lines to scroll and the pixels still left over. Positive lines scroll toward the newest
 * output, as on any phone list.
 */
export function dragToLines(dyPx, carryPx, cellHeight) {
  if (!(cellHeight > 0)) return { lines: 0, carry: 0 }
  const total = carryPx + dyPx
  const lines = Math.trunc(total / cellHeight)
  return { lines, carry: total - lines * cellHeight }
}

/**
 * One-finger drag on `element` scrolls the terminal by lines. A tap (no whole line of movement)
 * is left alone, so it still focuses the terminal and opens the keyboard.
 */
export function scrollByTouch({ element, cellHeight, scrollLines }) {
  let lastY = null
  let carry = 0
  element.addEventListener(
    'touchstart',
    (event) => {
      lastY = event.touches.length === 1 ? event.touches[0].clientY : null
      carry = 0
    },
    { passive: true }
  )
  element.addEventListener(
    'touchmove',
    (event) => {
      if (lastY === null || event.touches.length !== 1) return
      const y = event.touches[0].clientY
      const step = dragToLines(lastY - y, carry, cellHeight())
      lastY = y
      carry = step.carry
      if (step.lines !== 0) {
        scrollLines(step.lines)
        event.preventDefault()
      }
    },
    { passive: false }
  )
  element.addEventListener('touchend', () => {
    lastY = null
  })
}
