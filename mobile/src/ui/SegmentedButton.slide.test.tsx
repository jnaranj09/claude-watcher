// The sliding pill (owner 2026-12-17): once the track measures itself, one pill sits under the
// selected tab (placed without motion the first time) and a change of `value` springs it to the new
// tab with `motion.springSettle`, whose overshoot is clamped (no bounce, owner 2026-12-18); while
// the pill slides, no tab paints its own fill.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SegmentedButton } from './SegmentedButton'
import { animationCalls } from './testing/reanimatedStub'
import { darkColors, motion, space } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const OPTIONS = [
  { value: 'chat', label: 'Chat' },
  { value: 'terminal', label: 'Terminal' }
] as const
const TRACK = 328
const TAB = (TRACK - 2 * space.xs) / 2

const element = (value: 'chat' | 'terminal') => (
  <SegmentedButton testID="sw" options={OPTIONS} value={value} onChange={vi.fn()} />
)
function mount(): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(element('chat'))
  })
  const t = tree as ReactTestRenderer
  act(() => {
    const group = t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'sw')
    ;(group.props.onLayout as (e: unknown) => void)({
      nativeEvent: { layout: { width: TRACK, height: 40, x: 0, y: 0 } }
    })
  })
  return t
}
const pill = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.find((n) => typeof n.type === 'string' && n.props.testID === 'sw-pill')
const springs = () => animationCalls.filter((c) => c.fn === 'withSpring')

beforeEach(() => {
  animationCalls.length = 0
})

describe('SegmentedButton sliding pill', () => {
  it('after the track measures, one pill a tab wide sits under the first tab, placed without motion', () => {
    const t = mount()
    const style = StyleSheet.flatten(pill(t).props.style) as {
      width: number
      backgroundColor: string
      transform: { translateX: number }[]
    }
    expect(style.width).toBe(TAB)
    expect(style.backgroundColor).toBe(darkColors.secondaryCtr)
    expect(style.transform[0]?.translateX).toBe(0)
    expect(springs()).toHaveLength(0)
  })

  it('a new value slides the pill to that tab with a spring that never overshoots', () => {
    const t = mount()
    act(() => {
      t.update(element('terminal'))
    })
    expect(springs().map((c) => c.args)).toEqual([[TAB, motion.springSettle]])
    expect(motion.springSettle.overshootClamping).toBe(true)
  })

  it('while the pill slides, no tab paints its own fill', () => {
    const t = mount()
    const fills = t.root
      .findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityRole === 'radio')
      .map((r) => {
        const raw = r.props.style as object | ((s: { pressed: boolean }) => object)
        const s = typeof raw === 'function' ? raw({ pressed: false }) : raw
        return (StyleSheet.flatten(s) as { backgroundColor: string }).backgroundColor
      })
    expect(fills).toEqual(['transparent', 'transparent'])
  })
})
