// SegmentedButton (spec 2026-12-16 "Phone" SegmentedButton): one `radio` per segment named by its
// label, the selected one checked and in `secondaryCtr`, `onChange` with the pressed value, and a
// press on the selected segment changes nothing.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { SegmentedButton } from './SegmentedButton'
import { darkColors } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const OPTIONS = [
  { value: 'chat', label: 'Chat' },
  { value: 'terminal', label: 'Terminal' }
] as const

function mount(onChange: (v: 'chat' | 'terminal') => void): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<SegmentedButton options={OPTIONS} value="chat" onChange={onChange} />)
  })
  return tree as ReactTestRenderer
}
const segment = (tree: ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
function press(node: ReactTestInstance): void {
  act(() => {
    ;(node.props.onPress as () => void)()
  })
}

describe('SegmentedButton', () => {
  it('draws one radio per option, only the selected one checked and in secondaryCtr', () => {
    const tree = mount(vi.fn())
    const radios = tree.root.findAll(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityRole === 'radio'
    )
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Chat', 'Terminal'])
    expect(radios.map((r) => r.props.accessibilityState.checked)).toEqual([true, false])
    expect(radios.map((r) => r.props.style.backgroundColor)).toEqual([
      darkColors.secondaryCtr,
      'transparent'
    ])
  })

  it('a press on the other segment calls onChange with its value', () => {
    const onChange = vi.fn()
    const tree = mount(onChange)
    press(segment(tree, 'Terminal'))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('terminal')
  })

  it('a press on the selected segment changes nothing', () => {
    const onChange = vi.fn()
    const tree = mount(onChange)
    press(segment(tree, 'Chat'))
    press(segment(tree, 'Chat'))
    expect(onChange).not.toHaveBeenCalled()
  })
})
