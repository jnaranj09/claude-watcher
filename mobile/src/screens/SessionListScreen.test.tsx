// The session list, "B" (owner, device pass D6): one scrolling list, no tabs. Needs you sessions are
// the large cards, Working and Idle are rows under headings, the workspace switcher is the title.
// While the desktop does not answer the body says so instead of showing sessions.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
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

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

describe('SessionListScreen', () => {
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore.getState().applySnapshot([
      card({
        id: 'a',
        column: 'needs-you',
        status: 'NeedsPermission',
        pendingToolName: 'Bash',
        pendingToolDetail: 'ls'
      }),
      card({ id: 'b', column: 'working' }),
      card({ id: 'c', column: 'idle', status: 'Idle' })
    ])
  })

  it('is one list under headings, with no tabs', async () => {
    const tree = await render()
    expect(tree.root.findAll((n) => n.props.accessibilityRole === 'tablist')).toHaveLength(0)
    const headers = tree.root
      .findAll((n) => n.props.accessibilityRole === 'header')
      .map((n) => n.props.accessibilityLabel)
    expect(headers).toContain('Needs you, 1')
    expect(headers).toContain('Working, 1')
    expect(headers).toContain('Idle, 1')
  })

  it('shows the pending command on the Needs you card', async () => {
    expect(texts(await render())).toContain('Bash: ls')
  })

  it('has the workspace switcher in the title bar and the Connected pill', async () => {
    const tree = await render()
    const buttons = tree.root
      .findAll((n) => String(n.type) === 'Pressable')
      .map((n) => n.props.accessibilityLabel)
    expect(buttons.some((l) => typeof l === 'string' && l.startsWith('Workspaces: '))).toBe(true)
    expect(texts(tree)).toContain('Connected')
  })

  it('while the desktop does not answer it shows no sessions, only the line and the banner', async () => {
    useConnectionStore.setState({ state: 'noAnswer' })
    const tree = await render()
    expect(texts(tree)).toContain('Sessions show here when the desktop answers.')
    expect(texts(tree)).toContain("Can't reach the desktop")
    expect(texts(tree)).not.toContain('a')
    expect(texts(tree)).not.toContain('Connected')
  })
})
