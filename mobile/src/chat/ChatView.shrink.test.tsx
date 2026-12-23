// A conversation that was at the bottom stays at the bottom when its viewport shrinks (spec
// 2026-12-22 "Phone": the keyboard, the notice and the box take height from the list).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatView } from './ChatView'
import { useChatStore, type ChatEntry } from './chatStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const target = { kind: 'live', terminalId: 't1' } as const
const scrollToEnd = vi.fn()
let tree: ReactTestRenderer | undefined

async function render(): Promise<ReactTestRenderer> {
  useChatStore.setState({
    entries: {
      'live:t1': {
        target,
        items: [{ kind: 'prompt', id: '1:a', text: 'hi', cut: false }],
        earlier: null,
        earlierPhase: 'idle',
        phase: 'idle',
        gap: false
      } as unknown as ChatEntry
    }
  })
  await act(async () => {
    tree = create(<ChatView target={target} />, {
      createNodeMock: (e) => (String(e.type) === 'ScrollView' ? { scrollToEnd } : null)
    })
  })
  return tree as ReactTestRenderer
}
const list = (t: ReactTestRenderer) => t.root.find((n) => String(n.type) === 'ScrollView')
const layout = (t: ReactTestRenderer, height: number): void => {
  act(() =>
    (list(t).props.onLayout as (e: object) => void)({ nativeEvent: { layout: { height } } })
  )
}
const scrollTo = (t: ReactTestRenderer, y: number): void => {
  act(() =>
    (list(t).props.onScroll as (e: object) => void)({
      nativeEvent: {
        contentOffset: { y },
        contentSize: { height: 1000 },
        layoutMeasurement: { height: 400 }
      }
    })
  )
}

beforeEach(() => scrollToEnd.mockClear())
afterEach(() => {
  act(() => tree?.unmount())
  useChatStore.setState({ entries: {} })
})

describe('ChatView when its viewport shrinks', () => {
  it('at the bottom: scrolls to the end', async () => {
    const t = await render()
    scrollTo(t, 600)
    scrollToEnd.mockClear()
    layout(t, 200)
    expect(scrollToEnd).toHaveBeenCalledWith({ animated: false })
  })

  it('scrolled up: stays where it is', async () => {
    const t = await render()
    scrollTo(t, 100)
    scrollToEnd.mockClear()
    layout(t, 200)
    expect(scrollToEnd).not.toHaveBeenCalled()
  })
})
