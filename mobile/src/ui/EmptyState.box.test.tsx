// The empty body fills and centres like StatePage and rises in (phone-motion D8).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { describe, expect, it } from 'vitest'
import { EmptyState } from './EmptyState'
import { space } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('EmptyState box', () => {
  it('fills, centres and rises in', async () => {
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(<EmptyState icon="idle" text="Nothing here" />)
    })
    const root = (tree as ReactTestRenderer).root.findByType('Animated.View' as never)
    expect(StyleSheet.flatten(root.props.style)).toEqual({
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: space.lg,
      padding: space.xxxl
    })
    expect(root.props.entering.name).toBe('FadeInDown')
    expect(root.props.entering.calls.map((c: unknown[]) => c[0])).toContain('springify')
  })
})
