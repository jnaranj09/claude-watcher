// The pill's first placement under a tab that is not the first (the default mode is Terminal):
// it is put there without motion, not slid from 0.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SegmentedButton } from './SegmentedButton'
import { animationCalls } from './testing/reanimatedStub'
import { space } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const OPTIONS = [
  { value: 'chat', label: 'Chat' },
  { value: 'terminal', label: 'Terminal' }
] as const
const TRACK = 328
const TAB = (TRACK - 2 * space.xs) / 2

beforeEach(() => {
  animationCalls.length = 0
})

describe('SegmentedButton first place under the second tab', () => {
  it('the pill is placed under the second tab without a spring', () => {
    let tree: ReactTestRenderer | undefined
    act(() => {
      tree = create(
        <SegmentedButton testID="sw" options={OPTIONS} value="terminal" onChange={vi.fn()} />
      )
    })
    const t = tree as ReactTestRenderer
    act(() => {
      const group = t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'sw')
      ;(group.props.onLayout as (e: unknown) => void)({
        nativeEvent: { layout: { width: TRACK, height: 40, x: 0, y: 0 } }
      })
    })
    // The stub reads the shared value at render: render once more, as the device does on a frame.
    act(() => {
      t.update(
        <SegmentedButton testID="sw" options={OPTIONS} value="terminal" onChange={vi.fn()} />
      )
    })
    const pill = t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'sw-pill')
    const style = StyleSheet.flatten(pill.props.style) as { transform: { translateX: number }[] }
    expect(style.transform[0]?.translateX).toBe(TAB)
    expect(animationCalls.filter((c) => c.fn === 'withSpring')).toHaveLength(0)
  })
})
