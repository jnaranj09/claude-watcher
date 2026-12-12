// The day grid sits in the middle of a body wider than its 7 cells (device check 2026-12-11, F6:
// on a 411 dp phone it hugged the left edge), and still scrolls sideways when the body is narrower.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it } from 'vitest'
import { DayGrid } from './DayGrid'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mounted: ReactTestRenderer[] = []

describe('DayGrid placement', () => {
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
  })

  it('centres the grid in its sideways scroll and keeps the scroll', () => {
    let tree: ReactTestRenderer | undefined
    act(() => {
      tree = create(<DayGrid value={null} now={Date.UTC(2026, 11, 11, 12)} onPick={() => {}} />)
    })
    mounted.push(tree as ReactTestRenderer)
    const scroll = (tree as ReactTestRenderer).root.find(
      (n) => String(n.type) === 'ScrollView' && n.props.horizontal === true
    )
    const content = Object.assign({}, ...[scroll.props.contentContainerStyle].flat())
    expect(content.flexGrow).toBe(1)
    expect(content.justifyContent).toBe('center')
  })
})
