// Needs you is an open gold ring: no fill, no glyph (phone-motion D11).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { StatusMark } from './StatusMark'
import { darkColors, size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('StatusMark needs', () => {
  it('is an open ring in needsInk with no fill and no text', () => {
    let tree: ReactTestRenderer | undefined
    act(() => {
      tree = create(<StatusMark status="needs" />)
    })
    if (tree === undefined) throw new Error('not mounted')
    const style = Object.assign(
      {},
      ...[tree.root.findAll((n) => String(n.type) === 'View')[0]?.props.style].flat()
    )
    expect(style.borderWidth).toBe(size.outlineFocus)
    expect(style.borderColor).toBe(darkColors.needsInk)
    expect(style.backgroundColor).toBeUndefined()
    expect(tree.root.findAll((n) => String(n.type) === 'Text')).toHaveLength(0)
  })
})
