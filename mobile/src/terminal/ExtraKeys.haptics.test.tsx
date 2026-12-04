// Allow and Deny each fire one medium impact haptic (phone-motion D6), also under reduced motion;
// nothing else in the strip vibrates.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApprovalStrip, ExtraKeys } from './ExtraKeys'
import { NO_MODIFIERS } from './keys'
import { calls, reset as resetHaptics } from '../ui/testing/hapticsStub'
import { reset as resetMotion, setReducedMotion } from '../ui/testing/reanimatedStub'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => {
  resetHaptics()
  resetMotion()
})

function mount(element: React.JSX.Element): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(element)
  })
  return tree as ReactTestRenderer
}

const tap = (tree: ReactTestRenderer, testID: string): void => {
  const node = tree.root.findAll(
    (n) => String(n.type) === 'Pressable' && n.props.testID === testID
  )[0]
  act(() => (node?.props.onPress as () => void)())
}

describe('Allow and Deny haptics', () => {
  it('Allow and Deny fire one medium impact each', () => {
    const tree = mount(<ApprovalStrip onSend={vi.fn()} />)
    tap(tree, 'allow')
    tap(tree, 'deny')
    expect(calls).toEqual([
      { fn: 'impactAsync', arg: 'medium' },
      { fn: 'impactAsync', arg: 'medium' }
    ])
  })

  it('still fire under reduced motion', () => {
    setReducedMotion(true)
    const tree = mount(<ApprovalStrip onSend={vi.fn()} />)
    tap(tree, 'allow')
    expect(calls).toEqual([{ fn: 'impactAsync', arg: 'medium' }])
  })

  it('an extra key does not vibrate', () => {
    const tree = mount(<ExtraKeys mods={NO_MODIFIERS} onSend={vi.fn()} onToggle={vi.fn()} />)
    const key = tree.root.findAll((n) => String(n.type) === 'Pressable')[0]
    act(() => (key?.props.onPress as () => void)())
    expect(calls).toEqual([])
  })
})
