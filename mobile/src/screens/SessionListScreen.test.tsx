// The session list, "B" (owner, device pass D6): one scrolling list, no tabs. Needs you sessions are
// the large cards, Working and Idle are rows under headings, the workspace switcher is the bar's
// leading icon (and its name beside it).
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

describe('SessionListScreen workspace switcher', () => {
  const ws = (id: string, name: string, active: boolean): Record<string, unknown> => ({
    id,
    name,
    color: 'slate',
    active
  })

  async function renderWith(workspaces: unknown[]): Promise<ReactTestRenderer> {
    const client = {
      request: vi.fn(() => Promise.resolve(workspaces)),
      retry: vi.fn()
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

  const switcher = (tree: ReactTestRenderer): ReturnType<ReactTestRenderer['root']['find']> =>
    tree.root.find((n) => String(n.type) === 'Pressable' && n.props.testID === 'workspace-switcher')

  const dots = (tree: ReactTestRenderer): string[] =>
    tree.root
      .findAll(
        (n) =>
          typeof n.props.testID === 'string' && n.props.testID.startsWith('workspace-switcher-dot-')
      )
      .map((n) => String(n.props.testID))
      .filter((id, i, all) => all.indexOf(id) === i)

  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useBoardStore
      .getState()
      .applySnapshot([
        card({ id: 'here', workspaceId: 'w1', column: 'needs-you', status: 'NeedsPermission' }),
        card({ id: 'there', workspaceId: 'w2', column: 'working' }),
        card({ id: 'there2', workspaceId: 'w2', column: 'idle', status: 'Idle' })
      ])
  })

  it('dots the switcher with the top status of the other workspaces only', async () => {
    const tree = await renderWith([ws('w1', 'Personal', true), ws('w2', 'Ops', false)])
    // w1 holds a Needs you card, but it is on screen: the dot is w2's top status, Working.
    expect(dots(tree)).toEqual(['workspace-switcher-dot-working'])
    expect(switcher(tree).props.accessibilityLabel).toBe(
      'Workspaces: Personal, sessions working in another workspace'
    )
  })

  it('has no dot when the other workspaces hold no cards', async () => {
    const tree = await renderWith([ws('w1', 'Personal', false), ws('w2', 'Ops', true)])
    useBoardStore
      .getState()
      .applySnapshot([card({ id: 'only', workspaceId: 'w2', column: 'needs-you' })])
    await act(async () => {})
    expect(dots(tree)).toEqual([])
  })

  it('shows each workspace with its counts in the sheet', async () => {
    const tree = await renderWith([ws('w1', 'Personal', true), ws('w2', 'Ops', false)])
    await act(async () => {
      switcher(tree).props.onPress()
    })
    const rows = tree.root
      .findAll((n) => String(n.type) === 'Pressable')
      .map((n) => n.props.accessibilityLabel)
    expect(rows).toContain('Personal, 1 session, 1 needs you')
    expect(rows).toContain('Ops, 2 sessions, 1 working')
  })
})
