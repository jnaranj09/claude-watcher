// A held key repeats (spec 2026-11-28 phone key repeat): a tap still sends once on release; a hold
// ticks on the caller's timing until the finger lifts, the row scrolls (press-out), the key turns
// disabled or the screen goes away.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KeyButton } from './KeyButton'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The same shape as the arrows' timing, so the numbers read the same as the spec.
const delayMs = (tick: number): number => (tick === 0 ? 400 : Math.max(25, 80 - 2 * (tick - 1)))

function setup(disabled = false): {
  tree: ReactTestRenderer
  onPress: ReturnType<typeof vi.fn>
  ticks: number[]
  rerender: (disabled: boolean) => void
} {
  const onPress = vi.fn()
  const ticks: number[] = []
  const element = (d: boolean): React.JSX.Element => (
    <KeyButton
      label="←"
      name="Arrow left"
      onPress={onPress}
      disabled={d}
      repeat={{ delayMs, onTick: (tick) => ticks.push(tick) }}
    />
  )
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(element(disabled))
  })
  const t = tree as ReactTestRenderer
  return {
    tree: t,
    onPress,
    ticks,
    rerender: (d) => {
      act(() => {
        t.update(element(d))
      })
    }
  }
}

const pressable = (tree: ReactTestRenderer): Record<string, unknown> => {
  const node = tree.root.findAll((n) => String(n.type) === 'Pressable')[0]
  if (node === undefined) throw new Error('no pressable')
  return node.props as Record<string, unknown>
}
const call = (tree: ReactTestRenderer, prop: 'onPressIn' | 'onPressOut' | 'onPress'): void => {
  act(() => {
    ;(pressable(tree)[prop] as () => void)()
  })
}
const advance = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('KeyButton repeat', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('tap before the delay sends once via onPress, no ticks', () => {
    const { tree, onPress, ticks } = setup()
    call(tree, 'onPressIn')
    advance(399)
    call(tree, 'onPressOut')
    call(tree, 'onPress')
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(ticks).toEqual([])
  })

  it('hold repeats with the speeding-up timing', () => {
    const { tree, ticks } = setup()
    call(tree, 'onPressIn')
    advance(400)
    expect(ticks).toEqual([0])
    advance(80)
    expect(ticks).toEqual([0, 1])
    advance(78)
    expect(ticks).toEqual([0, 1, 2])
  })

  it('release after a repeat does not send again', () => {
    const { tree, onPress } = setup()
    call(tree, 'onPressIn')
    advance(400)
    call(tree, 'onPressOut')
    call(tree, 'onPress')
    expect(onPress).not.toHaveBeenCalled()
  })

  it('the next tap after a hold sends again', () => {
    const { tree, onPress } = setup()
    call(tree, 'onPressIn')
    advance(400)
    call(tree, 'onPressOut')
    call(tree, 'onPress')
    call(tree, 'onPressIn')
    call(tree, 'onPressOut')
    call(tree, 'onPress')
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  // Real React Native can drop a short tap's late press-out when the next touch starts first, so
  // a new press must clear the last press's timer itself or the arrow repeats for ever.
  it('a second press-in with no press-out between leaves one timer', () => {
    const { tree, ticks } = setup()
    call(tree, 'onPressIn')
    advance(100)
    call(tree, 'onPressIn')
    advance(100)
    call(tree, 'onPressOut')
    advance(2000)
    expect(ticks).toEqual([])
  })

  it('press-out stops ticks', () => {
    const { tree, ticks } = setup()
    call(tree, 'onPressIn')
    advance(400)
    call(tree, 'onPressOut')
    advance(1000)
    expect(ticks).toEqual([0])
  })

  it('turning disabled stops ticks', () => {
    const { tree, ticks, rerender } = setup()
    call(tree, 'onPressIn')
    advance(400)
    rerender(true)
    advance(1000)
    expect(ticks).toEqual([0])
  })

  it('unmount stops ticks', () => {
    const { tree, ticks } = setup()
    call(tree, 'onPressIn')
    advance(400)
    act(() => {
      tree.unmount()
    })
    advance(1000)
    expect(ticks).toEqual([0])
  })

  it('a key without repeat never ticks and still sends on press', () => {
    const onPress = vi.fn()
    let tree: ReactTestRenderer | undefined
    act(() => {
      tree = create(<KeyButton label="Esc" name="Escape" onPress={onPress} />)
    })
    const t = tree as ReactTestRenderer
    call(t, 'onPressIn')
    advance(2000)
    call(t, 'onPressOut')
    call(t, 'onPress')
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})
