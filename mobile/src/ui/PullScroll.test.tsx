// PullScroll (phone-motion D2, D2b): the pan feeds `pullModel`, and PullScroll runs each effect
// once: the armed tick, one `onRefresh` per armed release, the failed flag, and `reset`.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { panOf } from './testing/gestureHandlerStub'
import { calls as hapticCalls, reset as resetHaptics } from './testing/hapticsStub'
import {
  finishAnimations,
  reset as resetReanimated,
  setSpringValue
} from './testing/reanimatedStub'
import { reset as resetWorklets, scheduled } from './testing/workletsStub'
import { StyleSheet, Text } from 'react-native'
import { PullScroll, type PullScrollHandle } from './PullScroll'
import { motion } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Props {
  onRefresh?: () => Promise<void>
  busy?: boolean
  reset?: number
  onFailedChange?: (failed: boolean) => void
  handle?: React.RefObject<PullScrollHandle | null>
}

function element(p: Props): React.JSX.Element {
  return (
    <PullScroll
      onRefresh={p.onRefresh ?? (() => Promise.resolve())}
      {...(p.busy === undefined ? {} : { busy: p.busy })}
      {...(p.reset === undefined ? {} : { reset: p.reset })}
      {...(p.onFailedChange === undefined ? {} : { onFailedChange: p.onFailedChange })}
      {...(p.handle === undefined ? {} : { ref: p.handle })}
      testID="pull"
    >
      <Text>row</Text>
    </PullScroll>
  )
}

async function render(p: Props): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(element(p))
  })
  return tree as ReactTestRenderer
}

function lines(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => String(n.type) === 'Text')
    .map((n) => [n.props.children].flat().join(''))
    .filter((t) => t !== 'row')
}

/** The scroll view's onScroll: the stub's scroll handler takes the offset. */
async function scrollTo(tree: ReactTestRenderer, offset: number): Promise<void> {
  const scroll = tree.root.find((n) => typeof n.props.onScroll === 'function')
  await act(async () => {
    ;(scroll.props.onScroll as (y: number) => void)(offset)
  })
}

async function drag(tree: ReactTestRenderer, ...dys: number[]): Promise<() => Promise<void>> {
  const pan = panOf(tree)
  for (const dy of dys) {
    await act(async () => {
      pan.drag(dy)
    })
  }
  return async () => {
    await act(async () => {
      pan.release()
    })
  }
}

beforeEach(() => {
  resetHaptics()
  resetReanimated()
  resetWorklets()
})

/** The indicator's box springs back; the stub finishes it by hand. */
async function settle(): Promise<void> {
  await act(async () => {
    finishAnimations()
  })
}

/** The height of the box that holds the indicator. */
function boxHeight(tree: ReactTestRenderer): unknown {
  const box = tree.root.find(
    (n) =>
      String(n.type) === 'Animated.View' &&
      Array.isArray(n.props.style) &&
      StyleSheet.flatten(n.props.style).overflow === 'hidden'
  )
  return StyleSheet.flatten(box.props.style).height
}
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** A refresh shows `Refreshing` for at least `motion.refreshMin`: step the fake clock past it. */
async function waitRefreshMin(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(motion.refreshMin)
  })
}

describe('PullScroll', () => {
  it('shows nothing at rest', async () => {
    expect(lines(await render({}))).toEqual([])
  })

  it('busy shows Refreshing with no pull', async () => {
    expect(lines(await render({ busy: true }))).toEqual(['Refreshing'])
  })

  it('a pull at the top says Pull to refresh, then arms past pullArm with one tick', async () => {
    const tree = await render({})
    await drag(tree, 30)
    expect(lines(tree)).toEqual(['Pull to refresh'])
    expect(hapticCalls).toEqual([])
    const pan = panOf(tree)
    await act(async () => {
      pan.drag(80)
    })
    expect(lines(tree)).toEqual(['Release to refresh'])
    expect(hapticCalls).toEqual([{ fn: 'impactAsync', arg: 'light' }])
  })

  it('drag 80 at offset 0 arms with one impactAsync(Light)', async () => {
    const tree = await render({})
    await drag(tree, 80, 90, 100)
    expect(lines(tree)).toEqual(['Release to refresh'])
    expect(hapticCalls).toEqual([{ fn: 'impactAsync', arg: 'light' }])
  })

  it('an armed release runs onRefresh once; a second release while refreshing does not', async () => {
    vi.useFakeTimers()
    let finish: () => void = () => {}
    const onRefresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    const tree = await render({ onRefresh })
    await (
      await drag(tree, 80)
    )()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(lines(tree)).toEqual(['Refreshing'])
    await (
      await drag(tree, 100)
    )()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish()
    })
    await waitRefreshMin()
    expect(lines(tree)).toEqual(['Refreshing'])
    await settle()
    expect(lines(tree)).toEqual([])
  })

  it('a release short of pullArm runs nothing', async () => {
    const onRefresh = vi.fn(() => Promise.resolve())
    const tree = await render({ onRefresh })
    await (
      await drag(tree, 40)
    )()
    expect(onRefresh).not.toHaveBeenCalled()
    await settle()
    expect(lines(tree)).toEqual([])
  })

  it('a rejected onRefresh calls onFailedChange(true); a reset bump clears it', async () => {
    vi.useFakeTimers()
    const onFailedChange = vi.fn()
    const onRefresh = vi.fn(() => Promise.reject(new Error('resync_timeout')))
    const tree = await render({ onRefresh, onFailedChange, reset: 0 })
    await (
      await drag(tree, 80)
    )()
    await waitRefreshMin()
    expect(onFailedChange.mock.calls).toEqual([[true]])
    await settle()
    expect(lines(tree)).toEqual([])
    await act(async () => {
      tree.update(element({ onRefresh, onFailedChange, reset: 1 }))
    })
    expect(onFailedChange.mock.calls).toEqual([[true], [false]])
  })

  it('tryAgain from Failed clears the flag and runs onRefresh again', async () => {
    vi.useFakeTimers()
    const onFailedChange = vi.fn()
    const onRefresh = vi.fn(() => Promise.reject(new Error('not_connected')))
    const handle = createRef<PullScrollHandle>()
    const tree = await render({ onRefresh, onFailedChange, handle })
    await (
      await drag(tree, 80)
    )()
    await waitRefreshMin()
    await act(async () => {
      handle.current?.tryAgain()
    })
    await waitRefreshMin()
    expect(onRefresh).toHaveBeenCalledTimes(2)
    expect(onFailedChange.mock.calls).toEqual([[true], [false], [true]])
    expect(tree).toBeDefined()
  })

  it('the indicator stays drawn until its box has sprung back, then goes', async () => {
    const tree = await render({})
    await (
      await drag(tree, 40)
    )()
    expect(lines(tree)).toEqual(['Pull to refresh'])
    await settle()
    expect(lines(tree)).toEqual([])
  })

  it('dragging back to where the pull started closes the box', async () => {
    const tree = await render({})
    await drag(tree, 80, 0)
    expect(boxHeight(tree)).toBe(0)
  })

  it('a drag while scrolled down never crosses to the React Native thread', async () => {
    const tree = await render({})
    await scrollTo(tree, 10)
    await (
      await drag(tree, 20, 40, 80)
    )()
    expect(scheduled.count).toBe(0)
  })

  it('a pull while scrolled down shows no indicator', async () => {
    const tree = await render({})
    await scrollTo(tree, 10)
    await drag(tree, 80)
    expect(lines(tree)).toEqual([])
    expect(hapticCalls).toEqual([])
  })

  it('a drag up shows no indicator', async () => {
    const tree = await render({})
    await drag(tree, -80)
    expect(lines(tree)).toEqual([])
  })

  it('a result after unmount changes nothing', async () => {
    let fail: (e: Error) => void = () => {}
    const onFailedChange = vi.fn()
    const onRefresh = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject
        })
    )
    const tree = await render({ onRefresh, onFailedChange })
    await (
      await drag(tree, 80)
    )()
    await act(async () => {
      tree.unmount()
    })
    await act(async () => {
      fail(new Error('late'))
    })
    expect(onFailedChange).not.toHaveBeenCalled()
  })

  // Device pass: the box's spring back (motion.springSnappy) passes 0 for a few frames. A negative
  // height is no height to the layout, so the box took its content's height (the whole indicator):
  // the indicator and the list jumped back down to the Refreshing place, twice, after the pull.
  it('a spring that passes 0 never gives the box a negative height', async () => {
    const tree = await render({})
    const release = await drag(tree, 40)
    setSpringValue((to) => to - 10)
    await release()
    await settle()
    expect(boxHeight(tree)).toBe(0)
  })
})
