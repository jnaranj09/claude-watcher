// The motion stubs behave as their header comments say (later tasks build on them).
import { act, create } from 'react-test-renderer'
import { Pressable, pressIn, pressOut, Text } from './reactNativeStub'
import { beforeEach, describe, expect, it } from 'vitest'
import * as haptics from './hapticsStub'
import { Gesture, GestureDetector, panOf } from './gestureHandlerStub'
import Animated, {
  FadeInDown,
  finishAnimations,
  mountLog,
  reset as resetReanimated,
  setReducedMotion,
  useAnimatedScrollHandler,
  useReducedMotion,
  withSpring
} from './reanimatedStub'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => resetReanimated())

describe('reanimated stub', () => {
  it('logs mount and unmount and keeps entering', () => {
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(<Animated.View testID="a" entering={FadeInDown.duration(5)} />)
    })
    expect(tree.root.findByType('Animated.View' as never).props.entering.calls).toEqual([
      ['duration', [5]]
    ])
    act(() => tree.unmount())
    expect(mountLog).toEqual([
      { key: 'a', event: 'mount' },
      { key: 'a', event: 'unmount' }
    ])
  })

  it('finishes recorded animations and feeds reduced motion and scroll', () => {
    let done = false
    expect(withSpring(3, {}, () => (done = true))).toBe(3)
    expect(done).toBe(false)
    finishAnimations()
    expect(done).toBe(true)
    setReducedMotion(true)
    expect(useReducedMotion()).toBe(true)
    let y = -1
    useAnimatedScrollHandler((e) => (y = e.contentOffset.y))(42)
    expect(y).toBe(42)
  })
})

describe('gesture stub', () => {
  it('drives a pan from the tree', () => {
    const seen: string[] = []
    const pan = Gesture.Pan()
      .activeOffsetY(10)
      .onStart(() => seen.push('start'))
      .onUpdate((e) => seen.push(`update ${String(e.translationY)}`))
      .onEnd(() => seen.push('end'))
      .onFinalize(() => seen.push('finalize'))
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(
        <GestureDetector gesture={pan}>
          <Text>x</Text>
        </GestureDetector>
      )
    })
    const drive = panOf(tree)
    drive.drag(20)
    drive.drag(30)
    drive.release()
    expect(seen).toEqual(['start', 'update 20', 'update 30', 'end', 'finalize'])
    expect(pan.calls).toEqual([['activeOffsetY', [10]]])
  })
})

describe('haptics stub', () => {
  it('records calls until reset', async () => {
    haptics.reset()
    await haptics.impactAsync(haptics.ImpactFeedbackStyle.Light)
    expect(haptics.calls).toEqual([{ fn: 'impactAsync', arg: 'light' }])
    haptics.reset()
    expect(haptics.calls).toEqual([])
  })
})

describe('Pressable stub', () => {
  it('is not pressed by default and follows pressIn / pressOut', () => {
    const events: string[] = []
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(
        <Pressable
          onPressIn={() => events.push('in')}
          onPressOut={() => events.push('out')}
          style={({ pressed }: { pressed: boolean }) => ({ opacity: pressed ? 0.5 : 1 })}
        />
      )
    })
    const host = (): { props: Record<string, unknown> } =>
      tree.root.findByType('Pressable' as never)
    expect(host().props.style).toEqual({ opacity: 1 })
    pressIn(host())
    expect(host().props.style).toEqual({ opacity: 0.5 })
    pressOut(host())
    expect(host().props.style).toEqual({ opacity: 1 })
    expect(events).toEqual(['in', 'out'])
  })
})
