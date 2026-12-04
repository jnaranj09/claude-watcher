// Pull-to-refresh on the session list (phone-motion D2, D2b): the pan drives `PullScroll`, an armed
// release calls `client.resync()`, a failure shows the `loadFailed` Banner with `Try again`.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { motion } from '../ui/tokens'
import { pressIn, pressOut } from '../ui/testing/reactNativeStub'
import { type PanGesture, panOf, reset as resetGestures } from '../ui/testing/gestureHandlerStub'
import { calls as hapticCalls, reset as resetHaptics } from '../ui/testing/hapticsStub'
import { finishAnimations, reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { reset as resetWorklets } from '../ui/testing/workletsStub'
import { ClientProvider } from './ClientContext'
import { WORDS } from '../copy'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
import { useNavStore } from './navStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const card = (id: string): RemoteSession => ({
  sessionName: id,
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: `t-${id}`,
  id
})

const realOpen = useNavStore.getState().open
let open: ReturnType<typeof vi.fn<(id: string) => void>>
let resync: ReturnType<typeof vi.fn<() => Promise<void>>>

async function render(): Promise<ReactTestRenderer> {
  const client = {
    request: vi.fn(() => Promise.resolve([])),
    retry: vi.fn(),
    resync
  } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <SessionListScreen />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

async function pull(tree: ReactTestRenderer, dy: number): Promise<void> {
  const pan = panOf(tree)
  await act(async () => {
    pan.drag(dy)
  })
  await act(async () => {
    pan.release()
  })
}

const settle = (): Promise<void> =>
  act(async () => {
    finishAnimations()
  })

/** A refresh shows `Refreshing` for at least `motion.refreshMin`: step the fake clock past it. */
const waitRefreshMin = (): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(motion.refreshMin)
  })

const press = async (tree: ReactTestRenderer, label: string): Promise<void> => {
  const b = tree.root.find(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label
  )
  await act(async () => {
    ;(b.props.onPress as () => void)()
  })
}

beforeEach(() => {
  open = vi.fn()
  useNavStore.setState({ open })
  resync = vi.fn(() => Promise.resolve())
  resetGestures()
  resetHaptics()
  resetReanimated()
  resetWorklets()
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore.getState().applySnapshot([card('a')])
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  useNavStore.setState({ open: realOpen })
})

describe('SessionListScreen pull', () => {
  it('a drag up or a scrolled list stays Idle', async () => {
    const tree = await render()
    await pull(tree, -80)
    const scroll = tree.root.find((n) => typeof n.props.onScroll === 'function')
    await act(async () => {
      ;(scroll.props.onScroll as (y: number) => void)(50)
    })
    await pull(tree, 80)
    expect(resync).not.toHaveBeenCalled()
    expect(texts(tree)).not.toContain('Refreshing')
  })

  it('an empty list can be pulled', async () => {
    useBoardStore.getState().applySnapshot([])
    const tree = await render()
    await pull(tree, 80)
    expect(resync).toHaveBeenCalledTimes(1)
  })

  it('arms with one Light tick and releases into one resync; resolve brings the indicator back', async () => {
    vi.useFakeTimers()
    const tree = await render()
    await pull(tree, 80)
    expect(hapticCalls).toEqual([{ fn: 'impactAsync', arg: 'light' }])
    expect(resync).toHaveBeenCalledTimes(1)
    expect(texts(tree)).toContain('Refreshing')
    await waitRefreshMin()
    await settle()
    expect(texts(tree)).not.toContain('Refreshing')
    expect(texts(tree)).not.toContain('Try again')
  })

  it('a rejected resync shows the loadFailed Banner; Try again resyncs', async () => {
    vi.useFakeTimers()
    resync.mockRejectedValueOnce(new Error('resync_timeout'))
    const tree = await render()
    await pull(tree, 80)
    await waitRefreshMin()
    expect(texts(tree)).toContain('Try again')
    await press(tree, 'Try again')
    expect(resync).toHaveBeenCalledTimes(2)
    expect(texts(tree)).not.toContain('Try again')
  })

  it('a snapshot that lands clears the Banner', async () => {
    vi.useFakeTimers()
    resync.mockRejectedValueOnce(new Error('resync_timeout'))
    const tree = await render()
    await pull(tree, 80)
    await waitRefreshMin()
    expect(texts(tree)).toContain('Try again')
    await act(async () => {
      useBoardStore.getState().applySnapshot([card('a')])
    })
    expect(texts(tree)).not.toContain('Try again')
  })

  it('a new pull clears the Banner', async () => {
    resync.mockRejectedValueOnce(new Error('resync_timeout'))
    const tree = await render()
    await pull(tree, 80)
    await settle()
    const pan = panOf(tree)
    await act(async () => {
      pan.drag(30)
    })
    expect(texts(tree)).not.toContain('Try again')
  })

  it('a disconnect while Failed removes the Banner, and it does not return on reconnect', async () => {
    vi.useFakeTimers()
    resync.mockRejectedValueOnce(new Error('resync_timeout'))
    const tree = await render()
    await pull(tree, 80)
    await waitRefreshMin()
    expect(texts(tree)).toContain(WORDS.loadFailed)
    await act(async () => {
      useConnectionStore.setState({ state: 'noAnswer' })
    })
    expect(texts(tree)).not.toContain(WORDS.loadFailed)
    await act(async () => {
      useConnectionStore.setState({ state: 'connected' })
    })
    expect(texts(tree)).not.toContain(WORDS.loadFailed)
  })

  it('a pull that starts on a card cancels touches in view and never opens the terminal', async () => {
    const tree = await render()
    const detector = tree.root.findAllByType('GestureDetector' as never)[0]
    const gesture = detector?.props.gesture as PanGesture
    // The real guard is this flag: the native layer cancels the card's press once the pan wins.
    // The stub never turns a release into `onPress`, so `open` staying untouched only shows that
    // the pull path itself never calls it.
    expect(gesture.calls).toContainEqual(['cancelsTouchesInView', [true]])
    const cardButton = tree.root.find(
      (n) =>
        String(n.type) === 'Pressable' &&
        String(n.props.accessibilityLabel).endsWith('Open terminal')
    )
    pressIn(cardButton)
    await pull(tree, 80)
    pressOut(cardButton)
    expect(open).not.toHaveBeenCalled()
  })

  it('a resync still pending across a disconnect and reconnect never shows a Banner when it fails', async () => {
    let fail: (e: Error) => void = () => {}
    resync.mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject
        })
    )
    const tree = await render()
    const noBanner = (): void => {
      expect(texts(tree)).not.toContain(WORDS.loadFailed)
    }
    await pull(tree, 80)
    noBanner()
    await act(async () => {
      useConnectionStore.setState({ state: 'noAnswer' })
    })
    noBanner()
    await act(async () => {
      useConnectionStore.setState({ state: 'connected' })
    })
    noBanner()
    await act(async () => {
      fail(new Error('resync_timeout'))
    })
    noBanner()
    expect(texts(tree)).not.toContain('Try again')
    await pull(tree, 80)
    expect(resync).toHaveBeenCalledTimes(2)
    noBanner()
  })
})
