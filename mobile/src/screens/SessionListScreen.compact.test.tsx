// A compact window (a phone held upright, under `windowClass.mediumMin`) gives the top bar's room to
// the workspace name: the Connected pill keeps only its dot, and TalkBack still hears the word.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { windowSize } from '../ui/testing/reactNativeStub'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

async function render(): Promise<ReactTestRenderer> {
  const client = { request: vi.fn(() => Promise.resolve([])), retry: vi.fn() } as unknown as Client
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

describe('SessionListScreen Connected pill by window size', () => {
  const wide = windowSize.value
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore.getState().applySnapshot([])
  })
  afterEach(() => {
    windowSize.value = wide
  })

  it('a compact window shows the Connected dot without its word, and TalkBack still hears it', async () => {
    windowSize.value = { width: 411, height: 914 }
    const tree = await render()
    expect(texts(tree)).not.toContain(WORDS.connected)
    expect(
      tree.root.findAll((n) => n.props.accessibilityLabel === WORDS.connected)
    ).not.toHaveLength(0)
  })

  it('a window of medium width or more shows the word', async () => {
    windowSize.value = { width: 600, height: 960 }
    expect(texts(await render())).toContain(WORDS.connected)
  })
})
