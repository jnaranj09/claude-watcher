// A copy's failure line (`Could not copy.`) stays above the Chat view until a later copy succeeds.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatPage, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { WORDS } from '../copy'
import { ClientProvider } from '../screens/ClientContext'
import { chatKey, useChatStore } from './chatStore'
import { ChatView } from './ChatView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const clip = vi.hoisted(() => ({ ok: [] as boolean[] }))
vi.mock('expo-clipboard', () => ({
  setStringAsync: () => Promise.resolve(clip.ok.shift() ?? true)
}))

const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const KEY = chatKey(TARGET)
const ID = '100:0f170000-0000-4000-8000-0000000000e1'
const PAGE: ChatPage = {
  sessionId: '0f170000-0000-4000-8000-0000000000a1',
  items: [
    {
      kind: 'answer',
      id: ID,
      blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: 'hi' }] }],
      blocksCut: false,
      raw: 'hi',
      cut: false
    }
  ],
  earlier: null,
  gap: false
}

let tree: ReactTestRenderer | undefined
const flush = (): Promise<void> =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')

beforeEach(async () => {
  clip.ok = []
  const client = {
    send: () => true,
    onFrame: () => () => undefined,
    request: () => Promise.resolve(PAGE)
  } as unknown as Client
  useChatStore.getState().open(KEY, TARGET, client)
  useChatStore.getState().setMode(KEY, 'chat')
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <ChatView target={TARGET} />
      </ClientProvider>
    )
  })
  await flush()
})
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
  useChatStore.getState().close(KEY)
})

async function copy(): Promise<void> {
  const button = (tree as ReactTestRenderer).root.find(
    (n) => typeof n.type === 'string' && n.props.testID === `chat-copy-${ID}`
  )
  act(() => (button.props.onPress as () => void)())
  await flush()
}

describe('the copy failure line', () => {
  it('a failed copy shows Could not copy.; a later successful copy clears it', async () => {
    clip.ok = [false, true]
    await copy()
    expect(textIn((tree as ReactTestRenderer).root)).toContain(WORDS.couldNotCopy)
    await copy()
    expect(textIn((tree as ReactTestRenderer).root)).not.toContain(WORDS.couldNotCopy)
  })
})
