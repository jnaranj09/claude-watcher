// The toolbar Copy's icon is the small icon (`size.iconSmall`, 18 dp), not the status mark (20 dp).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatItem, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { ClientProvider } from '../screens/ClientContext'
import { size } from '../ui/tokens'
import { ChatItemView } from './ChatItemView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const ID = '300:0f170000-0000-4000-8000-0000000000c8'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const item: ChatItem = {
  kind: 'answer',
  id: ID,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: 'hi' }] }],
  blocksCut: false,
  raw: 'hi',
  cut: false
}
let tree: ReactTestRenderer | undefined
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('toolbar Copy icon', () => {
  it('is size.iconSmall (18) square', () => {
    const client = { request: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
    act(() => {
      tree = create(
        <ClientProvider value={client as unknown as Client}>
          <ChatItemView item={item} target={TARGET} onCopyFailed={() => undefined} />
        </ClientProvider>
      )
    })
    const button = (tree as ReactTestRenderer).root.find(
      (n) => String(n.type) === 'Pressable' && n.props.testID === `chat-copy-${ID}`
    )
    const icon = button.find((n) => String(n.type) === 'Image')
    expect(size.iconSmall).toBe(18)
    expect(icon.props.style).toMatchObject({ width: size.iconSmall, height: size.iconSmall })
  })
})
