// No pressed fill on the switch (owner 2026-12-18): while a finger is down on a tab, the tab stays
// transparent, so only the sliding pill ever lights a tab (never two light tabs at once).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import { SegmentedButton } from './SegmentedButton'
import { pressIn } from './testing/reactNativeStub'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const OPTIONS = [
  { value: 'chat', label: 'Chat' },
  { value: 'terminal', label: 'Terminal' }
] as const

describe('SegmentedButton press', () => {
  it('a pressed tab that is not selected paints no fill', () => {
    let tree: ReactTestRenderer | undefined
    act(() => {
      tree = create(<SegmentedButton options={OPTIONS} value="chat" onChange={vi.fn()} />)
    })
    const find = () =>
      (tree as ReactTestRenderer).root.find(
        (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'Terminal'
      )
    pressIn(find())
    const style = StyleSheet.flatten(find().props.style) as { backgroundColor: string }
    expect(style.backgroundColor).toBe('transparent')
  })
})
