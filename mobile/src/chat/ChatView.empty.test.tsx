// An empty conversation uses the shared `EmptyState` (the idle icon and the line); a live view
// keeps its `Terminal` button under it. The loading spinner is `onVar`, like the app's others.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatPage, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { WORDS } from '../copy'
import { ClientProvider } from '../screens/ClientContext'
import { darkColors, lightColors } from '../ui/tokens'
import { chatKey, useChatStore } from './chatStore'
import { ChatView } from './ChatView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const EMPTY: ChatPage = {
  sessionId: '0f170000-0000-4000-8000-0000000000a2',
  items: [],
  earlier: null,
  gap: false
}
let tree: ReactTestRenderer | undefined
let key = ''
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  useChatStore.getState().close(key)
})
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')

async function mount(
  target: ChatTarget,
  request: () => Promise<unknown>
): Promise<ReactTestInstance> {
  key = chatKey(target)
  const client = { send: () => true, onFrame: () => () => undefined, request } as unknown as Client
  useChatStore.getState().open(key, target, client)
  useChatStore.getState().setMode(key, 'chat')
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <ChatView target={target} />
      </ClientProvider>
    )
  })
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
  return (tree as ReactTestRenderer).root
}

describe('Chat view empty state', () => {
  it('live: EmptyState icon + line, and the Terminal button under it', async () => {
    const root = await mount({ kind: 'live', terminalId: 't1' }, () => Promise.resolve(EMPTY))
    expect(root.findAll((n) => String(n.type) === 'Image').length).toBe(1)
    expect(textIn(root)).toContain(WORDS.chatEmptyLive)
    expect(
      root.findAll((n) => String(n.type) === 'Pressable' && textIn(n) === WORDS.terminal).length
    ).toBeGreaterThan(0)
  })

  it('past: EmptyState icon + line, no Terminal button', async () => {
    const root = await mount({ kind: 'past', id: '0f170000-0000-4000-8000-0000000000f3' }, () =>
      Promise.resolve(EMPTY)
    )
    expect(root.findAll((n) => String(n.type) === 'Image').length).toBe(1)
    expect(textIn(root)).toContain(WORDS.chatEmptyPast)
    expect(
      root.findAll((n) => String(n.type) === 'Pressable' && textIn(n) === WORDS.terminal).length
    ).toBe(0)
  })

  it('the loading spinner is onVar', async () => {
    const root = await mount({ kind: 'live', terminalId: 't2' }, () => new Promise(() => undefined))
    const spinner = root.find((n) => String(n.type) === 'ActivityIndicator')
    const onVar = [darkColors.onVar, lightColors.onVar]
    expect(onVar).toContain(spinner.props.color)
    expect([darkColors.primary, lightColors.primary]).not.toContain(spinner.props.color)
  })
})
