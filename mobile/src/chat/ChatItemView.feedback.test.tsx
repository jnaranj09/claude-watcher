// Review fixes of Task 9 (F17): a link no app opens shows `Could not open the link.` through the
// item's failure line (maintainability rule 6: a log is not a surface); Copy's TalkBack name follows
// its word; a double tap copies once.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatItem, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { ClientProvider } from '../screens/ClientContext'
import { ChatItemView } from './ChatItemView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const openURL = vi.hoisted(() => vi.fn((url: string) => Promise.resolve(url.length > 0)))
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Linking: { openURL }
}))
const clip = vi.hoisted(() => ({ texts: [] as string[] }))
vi.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => {
    clip.texts.push(text)
    return Promise.resolve(true)
  }
}))

const ID = '10:0f170000-0000-4000-8000-0000000000e1'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const ITEM: ChatItem = {
  kind: 'answer',
  id: ID,
  blocks: [
    {
      kind: 'paragraph',
      spans: [{ kind: 'link', href: 'https://x.example/a', spans: [{ kind: 'text', text: 'x' }] }]
    }
  ],
  blocksCut: false,
  raw: 'the raw text',
  cut: false
}

let tree: ReactTestRenderer | null = null
const failed = vi.fn()
function render(): ReactTestRenderer {
  const client = { request: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
  act(() => {
    tree = create(
      <ClientProvider value={client as unknown as Client}>
        <ChatItemView item={ITEM} target={TARGET} onCopyFailed={failed} />
      </ClientProvider>
    )
  })
  return tree as unknown as ReactTestRenderer
}
const hostWith = (t: ReactTestRenderer, key: string, value: string): ReactTestInstance =>
  t.root.find((n) => typeof n.type === 'string' && n.props[key] === value)

beforeEach(() => {
  vi.useFakeTimers()
  openURL.mockReset()
  failed.mockReset()
  clip.texts.length = 0
})
afterEach(() => {
  if (tree !== null) act(() => tree?.unmount())
  tree = null
  vi.useRealTimers()
})

describe('a link no app opens', () => {
  it('shows Could not open the link. and the sheet is closed', async () => {
    openURL.mockImplementation(() => Promise.reject(new Error('no activity')))
    const t = render()
    act(() => (hostWith(t, 'testID', `chat-link-${ID}-0`).props.onPress as () => void)())
    await act(async () => {
      ;(hostWith(t, 'accessibilityLabel', 'Open link').props.onPress as () => void)()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(openURL).toHaveBeenCalledWith('https://x.example/a')
    expect(failed).toHaveBeenCalledWith('Could not open the link.')
    expect(t.root.findAll((n) => n.props.accessibilityLabel === 'Open link')).toEqual([])
  })

  it('an opened link shows no line', async () => {
    openURL.mockImplementation(() => Promise.resolve(true))
    const t = render()
    act(() => (hostWith(t, 'testID', `chat-link-${ID}-0`).props.onPress as () => void)())
    await act(async () => {
      ;(hostWith(t, 'accessibilityLabel', 'Open link').props.onPress as () => void)()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(openURL).toHaveBeenCalledTimes(1)
    expect(failed).not.toHaveBeenCalled()
  })
})

describe('Copy feedback for TalkBack and a double tap', () => {
  it('the TalkBack name is Copy, then Copied while the label says so, then Copy', async () => {
    const t = render()
    const copy = (): ReactTestInstance => hostWith(t, 'testID', `chat-copy-${ID}`)
    expect(copy().props.accessibilityLabel).toBe('Copy')
    await act(async () => {
      ;(copy().props.onPress as () => void)()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(copy().props.accessibilityLabel).toBe('Copied')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(copy().props.accessibilityLabel).toBe('Copy')
  })

  it('two taps before the first copy ends copy once', async () => {
    const t = render()
    const press = hostWith(t, 'testID', `chat-copy-${ID}`).props.onPress as () => void
    await act(async () => {
      press()
      press()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(clip.texts).toEqual(['the raw text'])
  })
})
