// An answer's toolbar (owner 2026-12-17): Copy is its first tool, on the left, with its icon before
// the word; the word (`Copy`, `✓ Copied`) and the TalkBack name stay as I14 pins them.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { StyleSheet } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import type { ChatItem, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { ClientProvider } from '../screens/ClientContext'
import { ChatItemView } from './ChatItemView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const ID = '10:0f170000-0000-4000-8000-0000000000e2'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const ITEM: ChatItem = {
  kind: 'answer',
  id: ID,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: 'hello' }] }],
  blocksCut: false,
  raw: 'hello',
  cut: false
}

function render(): ReactTestRenderer {
  const client = { request: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(
      <ClientProvider value={client as unknown as Client}>
        <ChatItemView item={ITEM} target={TARGET} onCopyFailed={vi.fn()} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}
const copyButton = (tree: ReactTestRenderer): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.testID === `chat-copy-${ID}`)

describe('answer toolbar', () => {
  it('Copy sits on the left of its row', () => {
    let row: ReactTestInstance | null = copyButton(render()).parent
    const styleOf = (n: ReactTestInstance) =>
      StyleSheet.flatten(n.props.style) as { flexDirection?: string; justifyContent?: string }
    while (row !== null && !(String(row.type) === 'View' && styleOf(row).flexDirection === 'row'))
      row = row.parent
    expect(row).not.toBeNull()
    expect(styleOf(row as ReactTestInstance).justifyContent).toBe('flex-start')
  })

  it('Copy draws its icon before the word, and is named Copy', () => {
    const copy = copyButton(render())
    const kinds = copy
      .findAll((n) => ['Image', 'Text'].includes(String(n.type)))
      .map((n) => String(n.type))
    expect(kinds[0]).toBe('Image')
    expect(kinds).toContain('Text')
    expect(copy.props.accessibilityLabel).toBe('Copy')
  })
})
