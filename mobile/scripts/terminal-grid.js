// How many columns and rows fit a pixel box, for xterm's cell size. Pure (tested in
// terminal-grid.test.ts); `terminal-page.js` uses it. The bounds are the protocol's `view` bounds
// (`DimSchema` in src/shared/remote/protocol.ts): a size outside them is a bad frame.
export const MIN_DIM = 2
export const MAX_DIM = 1000
/** Frames to wait for xterm to measure its cells before giving up (about 2 s at 60 fps). */
export const MAX_MEASURE_FRAMES = 120

const clamp = (n) => Math.min(MAX_DIM, Math.max(MIN_DIM, n))

/** The grid for a box, or null while the cell size or the box is unknown. Never a made-up size:
 *  the pty follows the phone's size while it views, so a bogus one would resize a live session. */
export function gridFor(widthPx, heightPx, cellWidth, cellHeight) {
  if (!(cellWidth > 0) || !(cellHeight > 0) || !(widthPx > 0) || !(heightPx > 0)) return null
  return {
    cols: clamp(Math.floor(widthPx / cellWidth)),
    rows: clamp(Math.floor(heightPx / cellHeight))
  }
}

/**
 * Wait, frame by frame, until `measure()` gives a grid, then report it with `onGrid`. After
 * `maxFrames` without one, report `onUnavailable` once: a clear failure, never a size.
 */
export function measureThenFit({
  measure,
  schedule,
  onGrid,
  onUnavailable,
  maxFrames = MAX_MEASURE_FRAMES
}) {
  let frames = 0
  const step = () => {
    const grid = measure()
    if (grid !== null) {
      onGrid(grid)
      return
    }
    frames++
    if (frames >= maxFrames) onUnavailable()
    else schedule(step)
  }
  schedule(step)
}
