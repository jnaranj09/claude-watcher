// FilterSheet fixes from the device check (2026-12-11, F6): back from day mode, the body's scroll
// lands where it was even when the body is laid out again after the first `scrollTo` (the hidden
// body reports a clamped 0 first), and a box's bottom fade is one smooth gradient, not bands.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Tag } from '@shared/schemas/tag'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { windowSize } from '../ui/testing/reactNativeStub'
import { reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { FilterSheet } from './FilterSheet'
import { usePastFiltersStore } from './pastFiltersStore'
import { useTagsStore } from './tagsStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOW = new Date(2026, 11, 10, 12, 0).getTime()
const ROWS: RemotePastSession[] = [
  {
    id: 'a',
    name: 'a',
    cwd: '/w/api',
    tagIds: ['t1'],
    launchedAt: NOW - 7_200_000,
    endedAt: NOW - 3_600_000
  }
]
const TAGS: Tag[] = [{ id: 't1', name: 'one', color: 'blue', workspaceId: null }]

const scrolls: { id: unknown; y: number }[] = []
const mounted: ReactTestRenderer[] = []

async function renderSheet(): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <FilterSheet visible workspaceId="w" rows={ROWS} query="" onDismiss={() => {}} />,
      {
        createNodeMock: (el) => {
          const id = (el.props as { testID?: unknown }).testID
          return { scrollTo: (o: { y: number }) => scrolls.push({ id, y: o.y }) }
        }
      }
    )
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}
const body = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'ScrollView' && n.props.testID === 'dialog-body')
const pressable = (t: ReactTestRenderer, label: string, inId?: string): ReactTestInstance =>
  (inId === undefined
    ? t.root
    : t.root.find((n) => String(n.type) === 'View' && n.props.testID === inId)
  ).find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const scrollBody = (t: ReactTestRenderer, y: number): Promise<void> =>
  act(async () => body(t).props.onScroll({ nativeEvent: { contentOffset: { y } } }))

describe('FilterSheet on a device', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    windowSize.value = { width: 800, height: 1280 }
    scrolls.length = 0
    usePastFiltersStore.setState({ byWorkspace: {} })
    useTagsStore.getState().apply(TAGS)
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  })
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
    resetReanimated()
    useTagsStore.getState().clear()
    vi.useRealTimers()
  })

  it('back from day mode scrolls the body again once it is laid out, past a clamped 0', async () => {
    const t = await renderSheet()
    await scrollBody(t, 300)
    await act(async () => pressable(t, 'On a day', 'filter-ended').props.onPress())
    await act(async () => pressable(t, WORDS.cancel).props.onPress())
    // The body was hidden: its first scrollTo lands on short content and it reports a clamp.
    await scrollBody(t, 0)
    scrolls.length = 0
    await act(async () => body(t).props.onContentSizeChange(0, 1400))
    expect(scrolls).toEqual([{ id: 'dialog-body', y: 300 }])
  })

  it('a clamp reported before the re-layout does not replace the kept offset', async () => {
    const t = await renderSheet()
    await scrollBody(t, 300)
    await act(async () => pressable(t, 'On a day', 'filter-ended').props.onPress())
    await act(async () => pressable(t, WORDS.cancel).props.onPress())
    await scrollBody(t, 0)
    await act(async () => body(t).props.onContentSizeChange(0, 1400))
    await act(async () => pressable(t, 'On a day', 'filter-ended').props.onPress())
    scrolls.length = 0
    await act(async () => pressable(t, WORDS.cancel).props.onPress())
    expect(scrolls).toContainEqual({ id: 'dialog-body', y: 300 })
  })

  it("a box's bottom fade is one gradient from clear to the box colour", async () => {
    const t = await renderSheet()
    const box = t.root.find((n) => String(n.type) === 'View' && n.props.testID === 'filter-box-tag')
    const scroll = box.find((n) => String(n.type) === 'ScrollView')
    await act(async () => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: 192 } } })
      scroll.props.onContentSizeChange(0, 400)
    })
    const fade = box.find((n) => String(n.type) === 'View' && n.props.testID === 'filter-box-fade')
    expect(fade.findAll((n) => String(n.type) === 'View')).toHaveLength(1)
    const image = String(Object.assign({}, ...[fade.props.style].flat()).backgroundImage)
    expect(image).toMatch(/^linear-gradient\(to bottom, rgba\(.+, 0\), rgba\(.+, 1\)\)$/)
  })
})
