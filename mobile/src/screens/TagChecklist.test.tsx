// I20, one case per M1 row (spec 2026-12-10 phone tags): the phone's tag row machine, with a fake
// `write` the test settles by hand.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tag, TagToggle } from '@shared/schemas/tag'
import { liveTagRefusalCopy } from '@shared/copy/tagTerms'
import { RpcError } from '../connection/rpc'
import { TagChip } from '../ui/TagChip'
import { TagChecklist, type TagChecklistProps } from './TagChecklist'
import { useTagsStore } from './tagsStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const tag = (id: string, workspaceId: string | null = null): Tag => ({
  id,
  name: `name-${id}`,
  color: 'blue',
  workspaceId
})

interface Deferred {
  req: TagToggle
  ok(ids: string[]): void
  fail(error: unknown): void
}

function fakeWrite(): { write: TagChecklistProps['write']; calls: Deferred[] } {
  const calls: Deferred[] = []
  const write: TagChecklistProps['write'] = (req) =>
    new Promise<string[]>((resolve, reject) => {
      calls.push({ req, ok: resolve, fail: reject })
    })
  return { write, calls }
}

async function render(over: Partial<TagChecklistProps> = {}): Promise<{
  tree: ReactTestRenderer
  calls: Deferred[]
  onTagIds: ReturnType<typeof vi.fn>
  setProps(next: Partial<TagChecklistProps>): Promise<void>
}> {
  const { write, calls } = fakeWrite()
  const onTagIds = vi.fn()
  const props: TagChecklistProps = {
    sessionId: 's1',
    workspaceId: 'w',
    tagIds: [],
    write,
    refusalCopy: liveTagRefusalCopy,
    onTagIds,
    ...over
  }
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<TagChecklist {...props} />)
  })
  const t = tree as ReactTestRenderer
  return {
    tree: t,
    calls,
    onTagIds,
    setProps: async (next) => {
      Object.assign(props, next)
      await act(async () => t.update(<TagChecklist {...props} />))
    }
  }
}

const rows = (t: ReactTestRenderer): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityRole === 'checkbox')
const row = (t: ReactTestRenderer, label: string): ReactTestInstance => {
  const found = rows(t).find((r) => r.props.accessibilityLabel === label)
  if (found === undefined) throw new Error(`no row ${label}`)
  return found
}
const texts = (t: ReactTestRenderer): string[] =>
  t.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))
/** Runs `fn` (a write's answer), then lets the `.then` handlers run inside one `act`. */
const settle = async (fn: () => void): Promise<void> => {
  await act(async () => {
    fn()
    await Promise.resolve()
    await Promise.resolve()
  })
}
const press = async (r: ReactTestInstance): Promise<void> => {
  await act(async () => {
    r.props.onPress?.()
  })
}
const checked = (r: ReactTestInstance): boolean => r.props.accessibilityState.checked === true
const busy = (r: ReactTestInstance): boolean => r.props.accessibilityState.busy === true
const banner = (t: ReactTestRenderer): string[] =>
  t.root
    .findAll((n) => String(n.type) === 'View' && n.props.accessibilityRole === 'alert')
    .flatMap((n) => n.findAll((x) => String(x.type) === 'Text'))
    .map((x) => [x.props.children].flat().join(''))
    .filter((x) => x !== '!')

beforeEach(() => {
  useTagsStore.getState().apply([tag('a'), tag('b', 'w'), tag('z', 'other')])
})
afterEach(() => {
  useTagsStore.getState().clear()
  vi.restoreAllMocks()
})

describe('TagChecklist rows (M1)', () => {
  it('draws the visible tags, global first, with the TalkBack name and the Global end text', async () => {
    const { tree } = await render({ tagIds: ['b'] })
    expect(rows(tree).map((r) => r.props.accessibilityLabel)).toEqual(['name-a, Global', 'name-b'])
    expect(checked(row(tree, 'name-b'))).toBe(true)
    expect(checked(row(tree, 'name-a, Global'))).toBe(false)
    expect(texts(tree)).toContain('Global')
  })

  it('Idle -> Busy: a press sends one toggle and the row takes no press while busy', async () => {
    const { tree, calls } = await render({ tagIds: ['b'] })
    await press(row(tree, 'name-a, Global'))
    expect(calls.map((c) => c.req)).toEqual([{ id: 's1', tagId: 'a', on: true }])
    expect(busy(row(tree, 'name-a, Global'))).toBe(true)
    await press(row(tree, 'name-a, Global'))
    expect(calls).toHaveLength(1)
  })

  it('two rows busy at once resolve independently', async () => {
    const { tree, calls } = await render({ tagIds: [] })
    await press(row(tree, 'name-a, Global'))
    await press(row(tree, 'name-b'))
    expect(calls).toHaveLength(2)
    expect(busy(row(tree, 'name-a, Global'))).toBe(true)
    expect(busy(row(tree, 'name-b'))).toBe(true)
    await settle(() => calls[1]?.ok(['b']))
    expect(busy(row(tree, 'name-b'))).toBe(false)
    expect(busy(row(tree, 'name-a, Global'))).toBe(true)
    await settle(() => calls[0]?.fail(new RpcError('rpc_timeout', null)))
    expect(busy(row(tree, 'name-a, Global'))).toBe(false)
    expect(checked(row(tree, 'name-b'))).toBe(true)
  })

  it('draws each tag as its coloured TagChip', async () => {
    const { tree } = await render()
    expect(tree.root.findAllByType(TagChip).map((n) => n.props.tag.id)).toEqual(['a', 'b'])
  })

  it('a checked row sends on: false', async () => {
    const { tree, calls } = await render({ tagIds: ['b'] })
    await press(row(tree, 'name-b'))
    expect(calls[0]?.req).toEqual({ id: 's1', tagId: 'b', on: false })
  })

  it("Busy -> Idle: ok shows the answer's tagIds at once and reports them", async () => {
    const { tree, calls, onTagIds } = await render({ tagIds: ['b'] })
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.ok(['b', 'a']))
    expect(busy(row(tree, 'name-a, Global'))).toBe(false)
    expect(checked(row(tree, 'name-a, Global'))).toBe(true)
    expect(onTagIds).toHaveBeenCalledWith(['b', 'a'])
  })

  it('a state.delta (new tagIds) redraws the boxes', async () => {
    const { tree, calls, setProps } = await render({ tagIds: [] })
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.ok(['a']))
    await setProps({ tagIds: ['a', 'b'] })
    expect(checked(row(tree, 'name-b'))).toBe(true)
    await setProps({ tagIds: [] })
    expect(checked(row(tree, 'name-a, Global'))).toBe(false)
  })

  it.each([
    ['tag_not_found', 'That tag no longer exists.'],
    ['session_not_found', 'That session is no longer running.'],
    ['tag_out_of_scope', 'Could not update tags.'],
    ['store_write_failed', 'Could not update tags.'],
    ['already_open', 'Could not update tags.']
  ])('Busy -> Failed on %s: one Banner line and the old box', async (code, copy) => {
    const { tree, calls } = await render({ tagIds: ['b'] })
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.fail(new RpcError(code as 'tag_not_found', 404)))
    expect(banner(tree)).toEqual([copy])
    expect(busy(row(tree, 'name-a, Global'))).toBe(false)
    expect(checked(row(tree, 'name-a, Global'))).toBe(false)
    expect(checked(row(tree, 'name-b'))).toBe(true)
  })

  it('rpc_timeout shows `Could not update tags.`', async () => {
    const { tree, calls } = await render()
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.fail(new RpcError('rpc_timeout', null)))
    expect(banner(tree)).toEqual(['Could not update tags.'])
  })

  it('link drop fails the busy row', async () => {
    const { tree, calls } = await render()
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.fail(new RpcError('not_connected', null)))
    expect(busy(row(tree, 'name-a, Global'))).toBe(false)
    expect(banner(tree)).toEqual(['Could not update tags.'])
  })

  it('a failure that is not an RpcError also says `Could not update tags.`', async () => {
    const { tree, calls } = await render()
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.fail(new Error('secret session text')))
    expect(banner(tree)).toEqual(['Could not update tags.'])
    expect(texts(tree).join('|')).not.toContain('secret')
  })

  it('Failed -> Busy: any press clears the banner and sends', async () => {
    const { tree, calls } = await render()
    await press(row(tree, 'name-a, Global'))
    await settle(() => calls[0]?.fail(new RpcError('rpc_timeout', null)))
    await press(row(tree, 'name-b'))
    expect(banner(tree)).toEqual([])
    expect(calls).toHaveLength(2)
    expect(calls[1]?.req).toEqual({ id: 's1', tagId: 'b', on: true })
  })

  it('drops a row whose tag left the list: a new tags frame, then the late answer is ignored', async () => {
    const { tree, calls, onTagIds } = await render()
    await press(row(tree, 'name-b'))
    await act(async () => useTagsStore.getState().apply([tag('a')]))
    expect(rows(tree).map((r) => r.props.accessibilityLabel)).toEqual(['name-a, Global'])
    await settle(() => calls[0]?.ok(['b']))
    expect(rows(tree).map((r) => r.props.accessibilityLabel)).toEqual(['name-a, Global'])
    expect(checked(row(tree, 'name-a, Global'))).toBe(false)
    expect(onTagIds).not.toHaveBeenCalled()
  })

  it('a tags frame redraws the rows with the same state', async () => {
    const { tree } = await render({ tagIds: ['a'] })
    await act(async () => useTagsStore.getState().apply([tag('a'), tag('c', 'w')]))
    expect(rows(tree).map((r) => r.props.accessibilityLabel)).toEqual(['name-a, Global', 'name-c'])
  })

  it('unmount with a request in flight: the answer is dropped, no state update warning', async () => {
    const { tree, calls, onTagIds } = await render()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await press(row(tree, 'name-a, Global'))
    await act(async () => tree.unmount())
    await settle(() => calls[0]?.ok(['a']))
    await act(async () => Promise.resolve())
    expect(onTagIds).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('unmount with a request that fails: no state update warning', async () => {
    const { tree, calls } = await render()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await press(row(tree, 'name-a, Global'))
    await act(async () => tree.unmount())
    await settle(() => calls[0]?.fail(new RpcError('rpc_timeout', null)))
    expect(error).not.toHaveBeenCalled()
  })
})

describe('TagChecklist list states', () => {
  it('shows an ActivityIndicator while the tag list is null', async () => {
    useTagsStore.getState().clear()
    const { tree } = await render()
    expect(tree.root.findAll((n) => String(n.type) === 'ActivityIndicator')).toHaveLength(1)
    expect(rows(tree)).toHaveLength(0)
  })

  it('says `No tags yet. Create and edit tags on the desktop.` when no tag is visible', async () => {
    useTagsStore.getState().apply([tag('z', 'other')])
    const { tree } = await render()
    expect(texts(tree)).toEqual(['No tags yet. Create and edit tags on the desktop.'])
  })

  it('shows the hint under the rows', async () => {
    const { tree } = await render()
    expect(texts(tree)).toContain('Create and edit tags on the desktop.')
  })
})
