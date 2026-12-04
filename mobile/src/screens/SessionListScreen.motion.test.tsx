// Card motion on the session list (phone-motion D4, I3): one flat keyed list, so a column change is a
// move; a stagger on the first show only; a pop when a card moves into Needs you; and while a finger
// is down on a row, nothing in the list moves, mounts or leaves.
import { StyleSheet } from 'react-native'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { motion } from '../ui/tokens'
import { pressIn, pressOut } from '../ui/testing/reactNativeStub'
import { panOf } from '../ui/testing/gestureHandlerStub'
import {
  animationCalls,
  finishAnimations,
  mountLog,
  reset as resetReanimated,
  type Builder
} from '../ui/testing/reanimatedStub'
import { WORDS } from '../copy'
import { EmptyState } from '../ui/EmptyState'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { useNavStore } from './navStore'
import { entryDelay } from './listItems'
import { SessionListScreen } from './SessionListScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const card = (over: Partial<RemoteSession> & { id: string }): RemoteSession => ({
  sessionName: over.id,
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: `t-${over.id}`,
  ...over
})

const needs = (id: string, at = 1): RemoteSession =>
  card({ id, column: 'needs-you', status: 'NeedsPermission', enteredColumnAt: at })

// Every tree is unmounted after its test: a live tree from an earlier test would re-render on this
// test's store writes and log its own mounts and pops.
const trees: ReactTestRenderer[] = []

async function render(): Promise<ReactTestRenderer> {
  const client = {
    request: vi.fn(() => Promise.resolve([])),
    retry: vi.fn(),
    resync: vi.fn(() => Promise.resolve())
  } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <SessionListScreen />
      </ClientProvider>
    )
  })
  trees.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

/** The list's rows and headers, in order: the Animated.View hosts keyed by the list key. */
const entries = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === 'Animated.View' && typeof n.props.testID === 'string')
const keys = (tree: ReactTestRenderer): string[] => entries(tree).map((n) => String(n.props.testID))
const entry = (tree: ReactTestRenderer, key: string): ReactTestInstance =>
  entries(tree).find((n) => n.props.testID === key) as ReactTestInstance
const callsOf = (b: unknown): [string, unknown[]][] => (b as Builder).calls
const delayOf = (b: unknown): unknown => callsOf(b).find(([m]) => m === 'delay')?.[1][0]
const config = (tree: ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'LayoutAnimationConfig')
const events = (key: string): string[] => mountLog.filter((e) => e.key === key).map((e) => e.event)
const pops = (): unknown[][] =>
  animationCalls.filter((c) => c.fn === 'withSequence').map((c) => c.args)
const cardPress = (tree: ReactTestRenderer, id: string): ReactTestInstance =>
  tree.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      typeof n.props.accessibilityLabel === 'string' &&
      n.props.accessibilityLabel.startsWith(`${id}, `) &&
      n.props.accessibilityLabel.endsWith('Open terminal')
  )
const delta = (s: RemoteSession): Promise<void> =>
  act(async () => {
    useBoardStore.getState().applyDelta({ type: 'session.updated', ...s })
  })

beforeEach(() => {
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().clear()
})
afterEach(() => {
  vi.useRealTimers()
  for (const t of trees.splice(0)) act(() => t.unmount())
  resetReanimated()
})

describe('SessionListScreen motion: one flat list', () => {
  it('renders one keyed sequence: a header per non-empty column, then its rows', async () => {
    useBoardStore.getState().applySnapshot([needs('n'), card({ id: 'w' })])
    const tree = await render()
    expect(keys(tree)).toEqual(['header:needs-you', 'n', 'header:working', 'w'])
  })

  it('a column change keeps one mount and records no exit (A1)', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    const tree = await render()
    await delta(needs('a', 2))
    expect(keys(tree)).toEqual(['header:needs-you', 'a', 'header:working', 'b'])
    expect(events('a')).toEqual(['mount'])
  })

  it('every row leaves with FadeOut over motion.exit and moves with a springy LinearTransition', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    const row = entry(tree, 'a')
    expect((row.props.exiting as Builder).name).toBe('FadeOut')
    expect(callsOf(row.props.exiting)).toContainEqual(['duration', [motion.exit]])
    expect((row.props.layout as Builder).name).toBe('LinearTransition')
    expect(callsOf(row.props.layout).map(([m]) => m)).toContain('springify')
    expect(callsOf(row.props.layout)).toContainEqual(['damping', [motion.spring.damping]])
  })

  it('no builder opts out of the system reduced-motion setting', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    const row = entry(tree, 'a')
    const all = [row.props.entering, row.props.exiting, row.props.layout].flatMap(callsOf)
    expect(all.map(([m]) => m)).not.toContain('reduceMotion')
  })
})

describe('SessionListScreen motion: first show', () => {
  it('staggers the first show by entryDelay of each entry index', async () => {
    useBoardStore.getState().applySnapshot([needs('n'), card({ id: 'w' })])
    const tree = await render()
    expect(entries(tree).map((n) => delayOf(n.props.entering))).toEqual(
      [0, 1, 2, 3].map(entryDelay)
    )
    expect((entry(tree, 'n').props.entering as Builder).name).toBe('FadeInDown')
    expect(config(tree).props.skipEntering).toBe(false)
    expect(useBoardStore.getState().staggerShown).toBe(true)
  })

  it('a card that arrives after the first show enters with no delay', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    await delta(card({ id: 'late', enteredColumnAt: 5 }))
    expect((entry(tree, 'late').props.entering as Builder).name).toBe('FadeInDown')
    expect(delayOf(entry(tree, 'late').props.entering)).toBeUndefined()
  })

  it('a remount skips entering', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    await render()
    for (const t of trees.splice(0)) act(() => t.unmount())
    const again = await render()
    expect(config(again).props.skipEntering).toBe(true)
  })

  it('an empty first mount does not use up the stagger', async () => {
    await render()
    expect(useBoardStore.getState().staggerShown).toBe(false)
  })

  it('clear() re-arms the stagger', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    await render()
    for (const t of trees.splice(0)) act(() => t.unmount())
    useBoardStore.getState().clear()
    expect(useBoardStore.getState().staggerShown).toBe(false)
    useBoardStore.getState().applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    const again = await render()
    expect(config(again).props.skipEntering).toBe(false)
    expect(delayOf(entry(again, 'b').props.entering)).toBe(entryDelay(2))
  })
})

describe('SessionListScreen motion: Needs-you pop', () => {
  it('pops 1 → popScale → 1 when a card moves from Working into Needs you', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    await render()
    await delta(needs('a', 2))
    expect(pops()).toEqual([[motion.popScale, 1]])
    // The pull indicator springs too (springSnappy): only the card springs use motion.spring.
    const springs = animationCalls.filter(
      (c) => c.fn === 'withSpring' && c.args[1] === motion.spring
    )
    expect(springs.map((c) => c.args)).toEqual([
      [motion.popScale, motion.spring],
      [1, motion.spring]
    ])
  })

  it('does not pop on mount, nor on a delta that keeps the card in Needs you', async () => {
    useBoardStore.getState().applySnapshot([needs('a')])
    await render()
    await delta(needs('a', 9))
    expect(pops()).toEqual([])
  })

  it('does not pop when a snapshot moves the card', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    await render()
    await act(async () => {
      useBoardStore.getState().applySnapshot([needs('a', 2)])
    })
    expect(pops()).toEqual([])
  })

  it('does not pop a new card that arrives in Needs you', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    await render()
    await delta(needs('new', 3))
    expect(pops()).toEqual([])
  })
})

describe('SessionListScreen motion: press hold (I3)', () => {
  it('press-in freezes layout on all rows, press-out releases it', async () => {
    useBoardStore.getState().applySnapshot([needs('n'), card({ id: 'a' }), card({ id: 'b' })])
    const tree = await render()
    expect(entries(tree)).toHaveLength(5)
    pressIn(cardPress(tree, 'a'))
    expect(entries(tree).map((n) => n.props.layout)).toEqual(entries(tree).map(() => undefined))
    pressOut(cardPress(tree, 'a'))
    expect(entries(tree).every((n) => n.props.layout !== undefined)).toBe(true)
  })

  it('a column change under a finger waits for press-out, then moves (and pops)', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    const tree = await render()
    pressIn(cardPress(tree, 'b'))
    await delta(needs('a', 2))
    expect(keys(tree)).toEqual(['header:working', 'a', 'b'])
    expect(pops()).toEqual([])
    pressOut(cardPress(tree, 'b'))
    expect(keys(tree)).toEqual(['header:needs-you', 'a', 'header:working', 'b'])
    expect(pops()).toEqual([[motion.popScale, 1]])
  })

  it('a card that leaves while a finger is down on another stays until press-out', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    const tree = await render()
    pressIn(cardPress(tree, 'b'))
    await act(async () => {
      useBoardStore
        .getState()
        .applyDelta({ type: 'session.removed', id: 'a', sessionName: 'a', projectPath: '/p' })
    })
    expect(keys(tree)).toContain('a')
    expect(events('a')).toEqual(['mount'])
    pressOut(cardPress(tree, 'b'))
    expect(keys(tree)).not.toContain('a')
    expect(events('a')).toEqual(['mount', 'unmount'])
  })

  it('a card that arrives while a finger is down waits for press-out', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    pressIn(cardPress(tree, 'a'))
    await delta(card({ id: 'late', enteredColumnAt: 5 }))
    expect(keys(tree)).not.toContain('late')
    pressOut(cardPress(tree, 'a'))
    expect(keys(tree)).toContain('late')
  })

  it.each([
    ['the Needs you card', 'n, '],
    ['the More actions button', 'More actions: a']
  ])('%s holds the list too', async (_what, label) => {
    useBoardStore.getState().applySnapshot([needs('n'), card({ id: 'a' })])
    const tree = await render()
    const target = tree.root.find(
      (n) =>
        String(n.type) === 'Pressable' &&
        typeof n.props.accessibilityLabel === 'string' &&
        n.props.accessibilityLabel.startsWith(label)
    )
    expect(entries(tree)).toHaveLength(4)
    pressIn(target)
    expect(entries(tree).map((n) => n.props.layout)).toEqual(entries(tree).map(() => undefined))
    pressOut(target)
    expect(entries(tree).every((n) => n.props.layout !== undefined)).toBe(true)
  })
})

describe('SessionListScreen motion: what a held card does', () => {
  const remove = (id: string): Promise<void> =>
    act(async () => {
      useBoardStore
        .getState()
        .applyDelta({ type: 'session.removed', id, sessionName: id, projectPath: '/p' })
    })
  const grows = (tree: ReactTestRenderer): unknown =>
    StyleSheet.flatten(
      tree.root.find((n) => n.props.contentContainerStyle !== undefined).props.contentContainerStyle
    ).flexGrow
  const moreOf = (tree: ReactTestRenderer, id: string): ReactTestInstance =>
    tree.root.find(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === `More actions: ${id}`
    )
  const realOpen = useNavStore.getState().open
  afterEach(() => useNavStore.setState({ open: realOpen }))

  it('the only card leaving under a finger shows no empty state until press-out', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    pressIn(cardPress(tree, 'a'))
    await remove('a')
    expect(tree.root.findAllByType(EmptyState)).toHaveLength(0)
    expect(keys(tree)).toContain('a')
    expect(grows(tree)).toBeUndefined()
    pressOut(cardPress(tree, 'a'))
    expect(tree.root.findAllByType(EmptyState)).toHaveLength(1)
    expect(grows(tree)).toBe(1)
  })

  it('a tap on a held card whose session left opens nothing', async () => {
    const open = vi.fn<(id: string) => void>()
    useNavStore.setState({ open })
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    pressIn(cardPress(tree, 'a'))
    await remove('a')
    await act(async () => {
      ;(cardPress(tree, 'a').props.onPress as () => void)()
    })
    expect(open).not.toHaveBeenCalled()
  })

  it('More on a held card whose session left opens no actions sheet', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    pressIn(moreOf(tree, 'a'))
    await remove('a')
    await act(async () => {
      ;(moreOf(tree, 'a').props.onPress as () => void)()
    })
    expect(
      tree.root.findAll(
        (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.rename
      )
    ).toHaveLength(0)
  })

  it('More on a live card still opens the actions sheet', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' })])
    const tree = await render()
    await act(async () => {
      ;(moreOf(tree, 'a').props.onPress as () => void)()
    })
    expect(
      tree.root.findAll(
        (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.rename
      ).length
    ).toBeGreaterThan(0)
  })

  it('with two fingers down, lifting one keeps the hold; lifting both releases it', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    const tree = await render()
    pressIn(cardPress(tree, 'a'))
    pressIn(cardPress(tree, 'b'))
    await remove('a')
    pressOut(cardPress(tree, 'b'))
    expect(keys(tree)).toContain('a')
    expect(entries(tree).map((n) => n.props.layout)).toEqual(entries(tree).map(() => undefined))
    pressOut(cardPress(tree, 'a'))
    expect(keys(tree)).not.toContain('a')
  })

  it('a disconnect while held ends the hold: on reconnect the list is live', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'a' }), card({ id: 'b' })])
    const tree = await render()
    pressIn(cardPress(tree, 'a'))
    await act(async () => {
      useConnectionStore.setState({ state: 'noAnswer' })
    })
    await remove('a')
    await act(async () => {
      useConnectionStore.setState({ state: 'connected' })
    })
    expect(keys(tree)).toEqual(['header:working', 'b'])
    expect(entries(tree).every((n) => n.props.layout !== undefined)).toBe(true)
  })
})

// The device pass's pull bug: the pull grows the box above the list, so every row's layout changes
// each frame. With `layout` on, Reanimated animated each row to its new place on its own spring, so
// the rows trailed and bounced behind the indicator (the indicator clipped under the top bar while
// the list still hung low). While the pull moves the list, no row runs a layout animation.
describe('SessionListScreen motion: the pull moves the list (device pass)', () => {
  const layouts = (tree: ReactTestRenderer): unknown[] => entries(tree).map((n) => n.props.layout)

  it('no row runs a layout animation from the first drag until the box has sprung back', async () => {
    vi.useFakeTimers()
    useBoardStore.getState().applySnapshot([needs('n'), card({ id: 'a' })])
    const tree = await render()
    expect(layouts(tree).every((l) => l !== undefined)).toBe(true)
    const pan = panOf(tree)
    await act(async () => {
      pan.drag(30)
    })
    expect(layouts(tree)).toEqual(layouts(tree).map(() => undefined))
    await act(async () => {
      pan.drag(90)
    })
    await act(async () => {
      pan.release()
    })
    // The refresh shows `Refreshing` for at least `motion.refreshMin`.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(motion.refreshMin)
    })
    // Refreshing, then the resync resolved: the box still springs back.
    expect(layouts(tree)).toEqual(layouts(tree).map(() => undefined))
    await act(async () => {
      finishAnimations()
    })
    expect(layouts(tree).every((l) => l !== undefined)).toBe(true)
  })
})
