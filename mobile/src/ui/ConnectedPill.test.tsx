// The compact Connected pill is a circle around its dot: the same padding on every side, so its width
// equals its height (the wide pill's side padding made a 32 x 16 stadium). The full pill keeps its
// wide padding for the word.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { ConnectedPill } from './ConnectedPill'
import { size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function pillStyle(compact: boolean): Promise<Record<string, number>> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<ConnectedPill label="Connected" compact={compact} />)
  })
  const root = (tree as ReactTestRenderer).root.find((n) => n.props.accessibilityLabel === 'Connected')
  return root.props.style as Record<string, number>
}

/** Outer width and height from the dot and the padding (the compact pill holds only the dot). */
function box(style: Record<string, number>): { width: number; height: number } {
  const h = style.paddingHorizontal ?? style.padding ?? 0
  const v = style.paddingVertical ?? style.padding ?? 0
  return { width: size.dot + 2 * h, height: size.dot + 2 * v }
}

describe('ConnectedPill', () => {
  it('compact is a circle: width equals height, fully rounded', async () => {
    const style = await pillStyle(true)
    const { width, height } = box(style)
    expect(width).toBe(height)
    expect(style.borderRadius).toBeGreaterThanOrEqual(height / 2)
  })

  it('compact keeps the full pill height', async () => {
    const full = box(await pillStyle(false))
    expect(box(await pillStyle(true)).height).toBe(full.height)
  })
})
