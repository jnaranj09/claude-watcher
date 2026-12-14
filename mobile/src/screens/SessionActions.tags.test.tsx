// F2 on the live list: ⋮ → Tags opens the `tags` mode of the same sheet (the session's name as the
// title, the subtitle `Tags`, the checklist, `Done`); back returns to the menu; `session.removed`
// closes the sheet (M1).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Tag } from '@shared/schemas/tag'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
import { useTagsStore } from './tagsStore'
import { finishAnimations, reset as resetReanimated } from '../ui/testing/reanimatedStub'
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
const tag = (id: string, workspaceId: string | null): Tag => ({
  id,
  name: `name-${id}`,
  color: 'blue',
  workspaceId
})

const request = vi.fn()
const trees: ReactTestRenderer[] = []
async function render(): Promise<ReactTestRenderer> {
  const client = {
    request,
    retry: vi.fn(),
    resync: vi.fn(() => Promise.resolve())
  } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <SessionListScreen />
      </ClientProvider>
    )
  })
  trees.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}
const byLabel = (tree: ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const press = (tree: ReactTestRenderer, label: string): Promise<void> =>
  act(async () => byLabel(tree, label).props.onPress())
const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))
const sheet = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === 'Modal')
const back = (tree: ReactTestRenderer): Promise<void> =>
  act(async () =>
    sheet(tree)
      .find((m) => m.props.onRequestClose !== undefined)
      ?.props.onRequestClose()
  )

describe('SessionActions Tags mode', () => {
  beforeEach(() => {
    request.mockReset()
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useTagsStore.getState().apply([tag('a', null), tag('b', 'w')])
    useBoardStore.getState().applySnapshot([card({ id: 'one', tagIds: ['b'] })])
  })
  afterEach(() => {
    for (const t of trees.splice(0)) act(() => t.unmount())
    resetReanimated()
    useTagsStore.getState().clear()
  })

  it('the Tags row opens the mode: name as title, subtitle Tags, one row per tag, Done', async () => {
    const tree = await render()
    await press(tree, 'More actions: one')
    expect(texts(tree)).toContain('Tags')
    await press(tree, 'Tags')
    const t = texts(tree)
    expect(t[t.lastIndexOf('one') + 1]).toBe('Tags')
    expect(byLabel(tree, 'name-a, Global').props.accessibilityState.checked).toBe(false)
    expect(byLabel(tree, 'name-b').props.accessibilityState.checked).toBe(true)
    expect(texts(tree)).toContain('Done')
    expect(texts(tree)).not.toContain('Rename')
  })

  it('a press sends sessions.tag with the one toggle', async () => {
    request.mockReturnValue(new Promise(() => undefined))
    const tree = await render()
    await press(tree, 'More actions: one')
    await press(tree, 'Tags')
    await press(tree, 'name-a, Global')
    expect(request).toHaveBeenCalledWith('sessions.tag', {
      body: { id: 'one', tagId: 'a', on: true }
    })
  })

  it('a refusal shows the live copy and keeps the sheet', async () => {
    request.mockRejectedValue(new RpcError('session_not_found', 404))
    const tree = await render()
    await press(tree, 'More actions: one')
    await press(tree, 'Tags')
    await press(tree, 'name-a, Global')
    expect(texts(tree)).toContain('That session is no longer running.')
  })

  it('a state.delta redraws the boxes while the sheet is open', async () => {
    const tree = await render()
    await press(tree, 'More actions: one')
    await press(tree, 'Tags')
    await act(async () => {
      useBoardStore
        .getState()
        .applyDelta({ type: 'session.updated', ...card({ id: 'one', tagIds: ['a'] }) })
    })
    expect(byLabel(tree, 'name-a, Global').props.accessibilityState.checked).toBe(true)
    expect(byLabel(tree, 'name-b').props.accessibilityState.checked).toBe(false)
  })

  it('Android back returns to the menu; Done closes the sheet', async () => {
    const tree = await render()
    await press(tree, 'More actions: one')
    await press(tree, 'Tags')
    await back(tree)
    expect(texts(tree)).toContain('Rename')
    expect(texts(tree)).not.toContain('Done')
    await press(tree, 'Tags')
    await press(tree, 'Done')
    expect(texts(tree)).not.toContain('Rename')
  })

  it('session.removed closes the sheet', async () => {
    const tree = await render()
    await press(tree, 'More actions: one')
    await press(tree, 'Tags')
    await act(async () => {
      useBoardStore
        .getState()
        .applyDelta({ type: 'session.removed', id: 'one', sessionName: 'one', projectPath: '/p' })
    })
    await act(async () => finishAnimations())
    expect(tree.root.findAll((n) => String(n.type) === 'Modal')).toHaveLength(0)
  })
})
