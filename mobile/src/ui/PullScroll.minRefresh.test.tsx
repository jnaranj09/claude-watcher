// A refresh shows `Refreshing` for at least `motion.refreshMin`: over a fast link the desktop's
// snapshot lands in a few ms, and the indicator vanished the moment the finger lifted (owner,
// device, 2026-12-04). A slower answer ends the refresh when it lands.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { panOf } from './testing/gestureHandlerStub'
import { reset as resetHaptics } from './testing/hapticsStub'
import { finishAnimations, reset as resetReanimated } from './testing/reanimatedStub'
import { reset as resetWorklets } from './testing/workletsStub'
import { PullScroll } from './PullScroll'
import { motion } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let tree: ReactTestRenderer | undefined

async function render(onRefresh: () => Promise<void>): Promise<ReactTestRenderer> {
  await act(async () => {
    tree = create(
      <PullScroll onRefresh={onRefresh} testID="pull">
        <Text>row</Text>
      </PullScroll>
    )
  })
  return tree as ReactTestRenderer
}

function lines(t: ReactTestRenderer): string[] {
  return t.root
    .findAll((n) => String(n.type) === 'Text')
    .map((n) => [n.props.children].flat().join(''))
    .filter((s) => s !== 'row')
}

async function pullAndRelease(t: ReactTestRenderer): Promise<void> {
  const pan = panOf(t)
  for (const dy of [10, motion.pullArm + 20]) {
    await act(async () => {
      pan.drag(dy)
    })
  }
  await act(async () => {
    pan.release()
  })
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function settle(): Promise<void> {
  await act(async () => {
    finishAnimations()
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  resetHaptics()
  resetReanimated()
  resetWorklets()
})

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
})

describe('PullScroll minimum refresh time', () => {
  it('an instant answer still shows Refreshing until refreshMin has passed', async () => {
    const t = await render(() => Promise.resolve())
    await pullAndRelease(t)
    await advance(motion.refreshMin - 1)
    await settle()
    expect(lines(t)).toEqual(['Refreshing'])
    await advance(1)
    await settle()
    expect(lines(t)).toEqual([])
  })

  it('an instant failure also waits refreshMin before the indicator goes', async () => {
    const t = await render(() => Promise.reject(new Error('resync_timeout')))
    await pullAndRelease(t)
    await advance(motion.refreshMin - 1)
    await settle()
    expect(lines(t)).toEqual(['Refreshing'])
    await advance(1)
    await settle()
    expect(lines(t)).toEqual([])
  })

  it('an answer slower than refreshMin ends the refresh when it lands, with no extra wait', async () => {
    let answer: () => void = () => undefined
    const t = await render(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve
        })
    )
    await pullAndRelease(t)
    await advance(motion.refreshMin + 500)
    await settle()
    expect(lines(t)).toEqual(['Refreshing'])
    await act(async () => {
      answer()
    })
    await settle()
    expect(lines(t)).toEqual([])
  })

  it('an unmount during the wait drops the late result', async () => {
    const t = await render(() => Promise.resolve())
    await pullAndRelease(t)
    act(() => t.unmount())
    tree = undefined
    await expect(advance(motion.refreshMin)).resolves.toBeUndefined()
  })
})
