// A cut code block ends in its cut note, which brings its own top inset; the body adds no bottom
// inset over it, so the note sits as close to the code as a normal block's bottom edge (F17 polish).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatItem, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { ClientProvider } from '../screens/ClientContext'
import { space } from '../ui/tokens'
import { ChatItemView } from './ChatItemView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const item: ChatItem = {
  kind: 'answer',
  id: '300:0f170000-0000-4000-8000-0000000000c9',
  blocks: [{ kind: 'code', lang: 'ts', text: 'const x = 1', cut: true }],
  blocksCut: false,
  raw: '```ts\nconst x = 1\n```',
  cut: false
}
let tree: ReactTestRenderer | undefined
afterEach(() => {
  if (tree !== undefined) act(() => tree?.unmount())
  tree = undefined
})

describe('cut code block inset', () => {
  it('a cut block body keeps the side inset and drops the bottom inset above the cut note', () => {
    const client = { request: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
    act(() => {
      tree = create(
        <ClientProvider value={client as unknown as Client}>
          <ChatItemView item={item} target={TARGET} onCopyFailed={() => undefined} />
        </ClientProvider>
      )
    })
    const body = (tree as ReactTestRenderer).root.find(
      (n) => String(n.type) === 'ScrollView' && n.props.horizontal === true
    )
    expect(body.props.contentContainerStyle).toEqual({
      paddingHorizontal: space.md
    })
  })
})
