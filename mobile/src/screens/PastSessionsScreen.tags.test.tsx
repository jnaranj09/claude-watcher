// F1 / F3 on the Past list (spec 2026-12-10 phone tags): each row shows its tags, a trailing ⋮
// (`Tags: <name>`) opens the Tags sheet (title: the record's name, subtitle `Tags`), a press sends
// `past.tag`, `already_open` is told in words, and the sheet closes when the record leaves the list.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Tag } from '@shared/schemas/tag'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { PastSessionsScreen } from './PastSessionsScreen'
import { usePastStore } from './pastStore'
import { useTagsStore } from './tagsStore'
import { useWorkspaceStore } from './workspaceStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const past = (id: string, tagIds: string[] = []): RemotePastSession => ({
  id,
  name: id,
  cwd: `/home/me/${id}`,
  endedAt: Date.now() - 3_600_000,
  tagIds,
  launchedAt: Date.now() - 7_200_000
})
const tag = (id: string, workspaceId: string | null): Tag => ({
  id,
  name: `name-${id}`,
  color: 'blue',
  workspaceId
})

let rows: RemotePastSession[]
let request: ReturnType<typeof vi.fn>
const mounted: ReactTestRenderer[] = []

async function render(): Promise<ReactTestRenderer> {
  const client = { request, retry: vi.fn() } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <PastSessionsScreen />
      </ClientProvider>
    )
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}
const byLabel = (tree: ReactTestRenderer, label: string): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const press = (tree: ReactTestRenderer, label: string): Promise<void> =>
  act(async () => byLabel(tree, label).props.onPress())
const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))
const modals = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll((n) => String(n.type) === 'Modal')

describe('PastSessionsScreen tags', () => {
  beforeEach(() => {
    rows = [past('alpha', ['a']), past('beta')]
    request = vi.fn((command: string) =>
      command === 'past.list'
        ? Promise.resolve({ sessions: rows })
        : Promise.resolve({ tagIds: [] })
    )
    usePastStore.setState({ changed: 0 })
    useTagsStore.getState().apply([tag('a', null), tag('b', 'w')])
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useWorkspaceStore.setState({
      workspaces: [{ id: 'w', name: 'Personal', color: 'slate', active: true }],
      picked: null
    })
    useNavStore.setState({ route: { name: 'past' } })
  })
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
    resetReanimated()
    useTagsStore.getState().clear()
  })

  it('a row draws its tag chips and says them in its TalkBack name', async () => {
    const tree = await render()
    expect(texts(tree)).toContain('name-a')
    expect(
      tree.root.find(
        (n) =>
          String(n.type) === 'Pressable' &&
          n.props.accessibilityHint === WORDS.open &&
          String(n.props.accessibilityLabel).startsWith('alpha')
      ).props.accessibilityLabel
    ).toBe('alpha, alpha · 1 h ago, tags: name-a')
    expect(
      tree.root.findAll((n) => String(n.type) === 'View' && n.props.testID === 'tag-chip-row')
    ).toHaveLength(1)
  })

  it('the ⋮ is named Tags: <name> and opens the sheet: name title, subtitle Tags, one row per tag', async () => {
    const tree = await render()
    await press(tree, 'Tags: alpha')
    const t = texts(tree)
    expect(t[t.lastIndexOf('alpha') + 1]).toBe('Tags')
    expect(byLabel(tree, 'name-a, Global').props.accessibilityState.checked).toBe(true)
    expect(byLabel(tree, 'name-b').props.accessibilityState.checked).toBe(false)
    expect(t).toContain(WORDS.done)
  })

  it('a press calls past.tag with the one toggle', async () => {
    const tree = await render()
    await press(tree, 'Tags: beta')
    await press(tree, 'name-b')
    expect(request).toHaveBeenCalledWith('past.tag', { body: { id: 'beta', tagId: 'b', on: true } })
  })

  it('already_open shows That session is already open', async () => {
    request = vi.fn((command: string) =>
      command === 'past.list'
        ? Promise.resolve({ sessions: rows })
        : Promise.reject(new RpcError('already_open', 409))
    )
    const tree = await render()
    await press(tree, 'Tags: beta')
    await press(tree, 'name-b')
    expect(texts(tree)).toContain('That session is already open')
  })

  it('Done closes the sheet', async () => {
    const tree = await render()
    await press(tree, 'Tags: beta')
    expect(texts(tree)).toContain(WORDS.done)
    await press(tree, WORDS.done)
    expect(texts(tree)).not.toContain(WORDS.done)
    expect(modals(tree).length).toBe(0)
  })

  it('closes the Past tags sheet when the record leaves the list', async () => {
    const tree = await render()
    await press(tree, 'Tags: beta')
    expect(texts(tree)).toContain(WORDS.done)
    rows = [past('alpha', ['a'])]
    await act(async () => usePastStore.getState().bump())
    expect(texts(tree)).not.toContain(WORDS.done)
  })

  it('the ⋮ is disabled while an Open runs, and a tap on the row still opens', async () => {
    let finish: (v: unknown) => void = () => undefined
    request = vi.fn((command: string) =>
      command === 'past.list'
        ? Promise.resolve({ sessions: rows })
        : new Promise((resolve) => {
            finish = resolve
          })
    )
    const tree = await render()
    const row = tree.root.find(
      (n) =>
        String(n.type) === 'Pressable' &&
        n.props.accessibilityHint === WORDS.open &&
        String(n.props.accessibilityLabel).startsWith('beta')
    )
    await act(async () => row.props.onPress())
    expect(request).toHaveBeenCalledWith('past.open', { body: { id: 'beta' } })
    expect(byLabel(tree, 'Tags: beta').props.accessibilityState.disabled).toBe(true)
    expect(byLabel(tree, 'Tags: alpha').props.accessibilityState.disabled).toBe(true)
    await act(async () => finish({ terminalId: 't1' }))
  })
})
