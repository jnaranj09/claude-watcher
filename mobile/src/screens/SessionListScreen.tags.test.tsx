// F1 and F6 on the live list: a card shows its tags as chips, in the catalog's draw order, and its
// TalkBack name ends `, tags: <names>`; a card with no visible tag draws no tag line.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Tag } from '@shared/schemas/tag'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from './ClientContext'
import { useBoardStore } from './boardStore'
import { SessionListScreen } from './SessionListScreen'
import { useTagsStore } from './tagsStore'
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
const tag = (id: string, workspaceId: string | null, name = id): Tag => ({
  id,
  name,
  color: 'blue',
  workspaceId
})

const trees: ReactTestRenderer[] = []
async function render(): Promise<ReactTestRenderer> {
  const client = {
    request: vi.fn(() => Promise.resolve([])),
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
const open = (tree: ReactTestRenderer, id: string): ReactTestInstance =>
  tree.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      typeof n.props.accessibilityLabel === 'string' &&
      n.props.accessibilityLabel.includes('Open terminal') &&
      n.props.accessibilityLabel.startsWith(id)
  )
const chipTexts = (tree: ReactTestRenderer, id: string): string[] =>
  tree.root
    .findAll((n) => String(n.type) === 'Text')
    .filter((n) => open(tree, id).findAll((x) => x === n).length > 0)
    .map((n) => [n.props.children].flat().join(''))

describe('SessionListScreen tags', () => {
  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useTagsStore.getState().apply([tag('g', null, 'Global one'), tag('own', 'w', 'Own one')])
  })
  afterEach(() => {
    for (const t of trees.splice(0)) act(() => t.unmount())
    useTagsStore.getState().clear()
  })

  it('a row shows its chips and its TalkBack name ends with the tags', async () => {
    useBoardStore
      .getState()
      .applySnapshot([card({ id: 'row', column: 'working', tagIds: ['own', 'g'] })])
    const tree = await render()
    expect(chipTexts(tree, 'row')).toEqual(expect.arrayContaining(['Global one', 'Own one']))
    expect(open(tree, 'row').props.accessibilityLabel).toMatch(/, tags: Global one, Own one$/)
  })

  it('a Needs you card shows its chips and the same TalkBack suffix', async () => {
    useBoardStore.getState().applySnapshot([
      card({
        id: 'need',
        column: 'needs-you',
        status: 'NeedsPermission',
        pendingToolName: 'Bash',
        pendingToolDetail: 'ls',
        tagIds: ['g']
      })
    ])
    const tree = await render()
    expect(chipTexts(tree, 'need')).toContain('Global one')
    expect(open(tree, 'need').props.accessibilityLabel).toMatch(/, tags: Global one$/)
  })

  it('a card with no visible tag draws no chip row and no suffix', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'bare', tagIds: ['gone', 'elsewhere'] })])
    const tree = await render()
    expect(tree.root.findAll((n) => n.props.testID === 'tag-chip-row')).toHaveLength(0)
    expect(open(tree, 'bare').props.accessibilityLabel).not.toContain('tags:')
  })

  it('draws nothing before the first tags frame', async () => {
    useTagsStore.getState().clear()
    useBoardStore.getState().applySnapshot([card({ id: 'row', tagIds: ['g'] })])
    const tree = await render()
    expect(tree.root.findAll((n) => n.props.testID === 'tag-chip-row')).toHaveLength(0)
  })

  it('a state.delta redraws the chips (F6)', async () => {
    useBoardStore.getState().applySnapshot([card({ id: 'row', tagIds: [] })])
    const tree = await render()
    await act(async () => {
      useBoardStore
        .getState()
        .applyDelta({ type: 'session.updated', ...card({ id: 'row', tagIds: ['g'] }) } as never)
    })
    expect(chipTexts(tree, 'row')).toContain('Global one')
  })
})
