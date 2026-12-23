// claude's three dots: they move only for `moving`, and stand faded when nothing proves activity.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WORDS } from '../copy'
import { ActivityDots } from './ActivityDots'
import { animationCalls, reset, setReducedMotion } from './testing/reanimatedStub'
import { motion, stateLayer } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cancelled = vi.hoisted(() => vi.fn())
vi.mock('react-native-reanimated', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  cancelAnimation: cancelled
}))

beforeEach(() => {
  reset()
  cancelled.mockReset()
})

type Props = Parameters<typeof ActivityDots>[0]

function render(props: Props): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(<ActivityDots {...props} />)
  })
  return tree as ReactTestRenderer
}

const host = (tree: ReactTestRenderer, name: string): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === name)
const opacities = (tree: ReactTestRenderer): unknown[] =>
  host(tree, 'Animated.View').map((n) => StyleSheet.flatten(n.props.style).opacity)
const repeats = (): number => animationCalls.filter((c) => c.fn === 'withRepeat').length

describe('ActivityDots', () => {
  it('moving draws three dots on one repeating value', () => {
    const tree = render({ state: 'moving', line: null })
    expect(host(tree, 'Animated.View')).toHaveLength(3)
    expect(repeats()).toBe(1)
    expect(opacities(tree)[0]).toBe(motion.dotLow)
  })

  it('under reduced motion moving stands still and is not faded', () => {
    setReducedMotion(true)
    const tree = render({ state: 'moving', line: null })
    expect(repeats()).toBe(0)
    expect(opacities(tree)).toEqual([1, 1, 1])
  })

  it.each(['quiet', 'unknown'] as const)('%s stands still and faded', (state) => {
    const tree = render({ state, line: null })
    expect(repeats()).toBe(0)
    expect(opacities(tree)).toEqual(Array(3).fill(stateLayer.disabled))
  })

  it('cancels the repeat when the state leaves moving', () => {
    const tree = render({ state: 'moving', line: null })
    expect(cancelled).not.toHaveBeenCalled()
    act(() => tree.update(<ActivityDots state="quiet" line={null} />))
    expect(cancelled).toHaveBeenCalledTimes(1)
  })

  it('cancels the repeat on unmount', () => {
    const tree = render({ state: 'moving', line: null })
    act(() => tree.unmount())
    expect(cancelled).toHaveBeenCalledTimes(1)
  })

  it('shows the line only when given, outside the named group, with no live region', () => {
    expect(host(render({ state: 'quiet', line: null }), 'Text')).toEqual([])
    const tree = render({ state: 'quiet', line: 'Nothing new for 20s' })
    const group = host(tree, 'View').filter((n) => n.props.accessible === true)
    expect(group.map((n) => n.props.accessibilityLabel)).toEqual([WORDS.claudeWorking])
    expect(group[0]?.findAll((n) => String(n.type) === 'Text')).toEqual([])
    // The lone space is `hug`'s slack: it keeps the last word on the line.
    expect(host(tree, 'Text').map((n) => n.children.filter((k) => typeof k === 'string'))).toEqual([
      ['Nothing new for 20s'],
      [' ']
    ])
    expect(tree.root.findAll((n) => n.props.accessibilityLiveRegion !== undefined)).toEqual([])
  })
})
