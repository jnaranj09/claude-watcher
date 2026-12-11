// I21 (spec 2026-12-10 phone tags, "Phone": `FilterSheet`, Day mode, Filter state; flows F4, F5):
// per workspace; pressing the picked preset clears it; `Clear all` empties the four types and keeps
// the search; a day pick returns with `On Tue, Dec 8`; the month arrows stop at the bounds; day cells
// are 48 dp at a 360 dp window and never under 48 dp at 320 dp (the grid scrolls sideways); a deleted
// tag leaves the filter (Review Focus 5); a type with no values shows `None yet.`; back from day mode
// returns to the sheet, the scrim closes all. `now` is pinned to 2026-12-10 (fake Date only).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { createElement, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_FILTERS } from '@shared/filters/sessionFilters'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Tag } from '@shared/schemas/tag'
import type { Client } from '../connection/client'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { focusCalls, windowSize } from '../ui/testing/reactNativeStub'
import { finishAnimations, reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { darkColors, touch } from '../ui/tokens'
import { ClientProvider } from './ClientContext'
import { FilterSheet } from './FilterSheet'
import { useNavStore } from './navStore'
import { PastSessionsScreen } from './PastSessionsScreen'
import { usePastFiltersStore } from './pastFiltersStore'
import { usePastStore } from './pastStore'
import { useTagsStore } from './tagsStore'
import { useWorkspaceStore } from './workspaceStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOW = new Date(2026, 11, 10, 12, 0).getTime()
const HOUR = 3_600_000
const row = (
  id: string,
  cwd: string,
  tagIds: string[],
  endedHoursAgo: number
): RemotePastSession => ({
  id,
  name: id,
  cwd,
  tagIds,
  launchedAt: NOW - (endedHoursAgo + 1) * HOUR,
  endedAt: NOW - endedHoursAgo * HOUR
})
const ROWS: RemotePastSession[] = [
  row('alpha', '/w/api', ['t1'], 1),
  row('beta', '/w/web', ['t2'], 30),
  row('gamma', '/w/api', [], 60)
]
const tag = (id: string, workspaceId: string | null): Tag => ({
  id,
  name: `name-${id}`,
  color: 'blue',
  workspaceId
})

const mounted: ReactTestRenderer[] = []
const pressables = (t: ReactTestRenderer): ReactTestInstance[] =>
  t.root.findAll((n) => String(n.type) === 'Pressable')
const byLabel = (t: ReactTestRenderer, label: string): ReactTestInstance =>
  t.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const press = (t: ReactTestRenderer, label: string): Promise<void> =>
  act(async () => byLabel(t, label).props.onPress())
/** A chip inside one type's chip row (`Today` is in Launched and in Ended). */
const chipIn = (t: ReactTestRenderer, type: string, label: string): ReactTestInstance =>
  t.root
    .find((n) => String(n.type) === 'View' && n.props.testID === `filter-${type}`)
    .find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const pressChip = (t: ReactTestRenderer, type: string, label: string): Promise<void> =>
  act(async () => chipIn(t, type, label).props.onPress())
const texts = (t: ReactTestRenderer): string[] =>
  t.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))
/** The sheet's title: the first header (the type sections are headers too). */
const title = (t: ReactTestRenderer): string =>
  [
    t.root.findAll((n) => String(n.type) === 'Text' && n.props.accessibilityRole === 'header')[0]
      ?.props.children
  ]
    .flat()
    .join('')
const subtitle = (t: ReactTestRenderer): string =>
  [
    t.root.find((n) => String(n.type) === 'Text' && n.props.testID === 'dialog-subtitle').props
      .children
  ]
    .flat()
    .join('')
const dayCells = (t: ReactTestRenderer): ReactTestInstance[] =>
  pressables(t).filter((n) => /2026|2025/.test(String(n.props.accessibilityLabel)))

function Host({ onDismiss, rows = ROWS }: { onDismiss: () => void; rows?: RemotePastSession[] }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <FilterSheet
        visible={open}
        workspaceId="w"
        rows={rows}
        query=""
        onDismiss={() => {
          onDismiss()
          setOpen(false)
        }}
      />
      {/* A way back in, as the screen's Filter button. */}
      {createElement('ReopenProbe', { onPress: () => setOpen(true) })}
    </>
  )
}

/** Every `scrollTo` a ScrollView's handle got, with that ScrollView's `testID`. */
const scrolls: { id: unknown; y: number; animated: boolean }[] = []

async function renderSheet(rows: RemotePastSession[] = ROWS) {
  const onDismiss = vi.fn()
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<Host onDismiss={onDismiss} rows={rows} />, {
      createNodeMock: (el) => {
        const id = (el.props as { testID?: unknown }).testID
        return {
          scrollTo: (o: { y: number; animated: boolean }) => scrolls.push({ id, ...o })
        }
      }
    })
  })
  mounted.push(tree as ReactTestRenderer)
  return { tree: tree as ReactTestRenderer, onDismiss }
}

async function renderScreen(): Promise<ReactTestRenderer> {
  const request = vi.fn(() => Promise.resolve({ sessions: ROWS }))
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={{ request, retry: vi.fn() } as unknown as Client}>
        <PastSessionsScreen />
      </ClientProvider>,
      {
        // A node keeps the props it was made with (the Filter button was `Filter, 2 on` then):
        // the `testID` names the node exactly.
        createNodeMock: (el) => ({
          label: (el.props as { accessibilityLabel?: string }).accessibilityLabel,
          testID: (el.props as { testID?: string }).testID
        })
      }
    )
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}
const filterButton = (t: ReactTestRenderer): ReactTestInstance =>
  t.root.find(
    (n) =>
      String(n.type) === 'Pressable' &&
      n.props.accessibilityRole === 'button' &&
      String(n.props.accessibilityLabel).startsWith('Filter')
  )

describe('FilterSheet (I21)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    windowSize.value = { width: 800, height: 1280 }
    focusCalls.length = 0
    scrolls.length = 0
    usePastFiltersStore.setState({ byWorkspace: {} })
    usePastStore.setState({ changed: 0 })
    useTagsStore.getState().apply([tag('t1', null), tag('t2', 'w')])
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useWorkspaceStore.setState({
      workspaces: [
        { id: 'w', name: 'Personal', color: 'slate', active: true },
        { id: 'v', name: 'Work', color: 'teal', active: false }
      ],
      picked: null
    })
    useNavStore.setState({ route: { name: 'past' } })
  })
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
    resetReanimated()
    useTagsStore.getState().clear()
    vi.useRealTimers()
  })

  it('pressing the picked preset clears that type', async () => {
    const { tree } = await renderSheet()
    await pressChip(tree, 'launched', 'Today')
    expect(usePastFiltersStore.getState().get('w').launched).toEqual({
      kind: 'preset',
      range: 'today'
    })
    expect(chipIn(tree, 'launched', 'Today').props.accessibilityState.checked).toBe(true)
    await pressChip(tree, 'launched', 'Today')
    expect(usePastFiltersStore.getState().get('w').launched).toBeNull()
    expect(chipIn(tree, 'launched', 'Today').props.accessibilityState.checked).toBe(false)
  })

  it('a pick applies at once: the count line names shown and hidden rows', async () => {
    const { tree } = await renderSheet()
    expect(subtitle(tree)).toBe('3 shown · 0 hidden')
    await press(tree, 'name-t1, Global')
    expect(usePastFiltersStore.getState().get('w').tagIds).toEqual(['t1'])
    expect(subtitle(tree)).toBe('1 shown · 2 hidden')
    await press(tree, 'api')
    expect(usePastFiltersStore.getState().get('w').folders).toEqual(['/w/api'])
  })

  it('a type with no values shows None yet.', async () => {
    useTagsStore.getState().apply([])
    const { tree } = await renderSheet([])
    expect(texts(tree).filter((s) => s === WORDS.noneYet)).toHaveLength(2)
  })

  it('a day pick returns to the sheet with the chip reading On Tue, Dec 8', async () => {
    const { tree } = await renderSheet()
    await pressChip(tree, 'ended', 'On a day')
    expect(title(tree)).toBe('Ended on a day')
    expect(subtitle(tree)).toBe('Pick one day.')
    await press(tree, 'Tuesday, December 8, 2026')
    expect(title(tree)).toBe('Filter')
    expect(usePastFiltersStore.getState().get('w').ended).toEqual({ kind: 'on', day: '2026-12-08' })
    expect(chipIn(tree, 'ended', 'On Tue, Dec 8').props.accessibilityState.checked).toBe(true)
  })

  it('Since a day titles the mode and its hint, and a pick reads Since Tue, Dec 8', async () => {
    const { tree } = await renderSheet()
    await pressChip(tree, 'launched', 'Since a day')
    expect(title(tree)).toBe('Launched since a day')
    expect(subtitle(tree)).toBe('From the picked day up to today.')
    await press(tree, 'Tuesday, December 8, 2026')
    expect(chipIn(tree, 'launched', 'Since Tue, Dec 8').props.accessibilityState.checked).toBe(true)
  })

  it('the month arrows stop at the bounds: Next in this month, Previous 12 months back', async () => {
    const { tree } = await renderSheet()
    await pressChip(tree, 'ended', 'On a day')
    expect(byLabel(tree, 'Next month').props.accessibilityState.disabled).toBe(true)
    for (let i = 0; i < 11; i++) await press(tree, 'Previous month')
    expect(byLabel(tree, 'Previous month').props.accessibilityState.disabled).toBe(false)
    expect(byLabel(tree, 'Next month').props.accessibilityState.disabled).toBe(false)
    await press(tree, 'Previous month')
    expect(texts(tree)).toContain('December 2025')
    expect(byLabel(tree, 'Previous month').props.accessibilityState.disabled).toBe(true)
  })

  it('a future day is disabled and today is not', async () => {
    const { tree } = await renderSheet()
    await pressChip(tree, 'ended', 'On a day')
    expect(byLabel(tree, 'Friday, December 11, 2026').props.accessibilityState.disabled).toBe(true)
    expect(byLabel(tree, 'Thursday, December 10, 2026').props.accessibilityState.disabled).toBe(
      false
    )
  })

  it.each([360, 320])(
    'day cells are never under 48 dp at a %i dp window, in a sideways scroll',
    async (width) => {
      windowSize.value = { width, height: 800 }
      const { tree } = await renderSheet()
      await pressChip(tree, 'ended', 'On a day')
      const cells = dayCells(tree)
      expect(cells.length).toBe(31)
      expect(
        cells.every(
          (c) => c.props.style.minWidth === touch.min && c.props.style.minHeight === touch.min
        )
      ).toBe(true)
      const scroll = tree.root.find(
        (n) => String(n.type) === 'ScrollView' && n.props.horizontal === true
      )
      expect(scroll.findAll((n) => cells.includes(n))).toHaveLength(31)
    }
  )

  it('back and Cancel in day mode return to the sheet; the scrim closes it all', async () => {
    const { tree, onDismiss } = await renderSheet()
    await pressChip(tree, 'ended', 'On a day')
    await act(async () => tree.root.find((n) => String(n.type) === 'Modal').props.onRequestClose())
    expect(title(tree)).toBe('Filter')
    await pressChip(tree, 'ended', 'On a day')
    await press(tree, WORDS.cancel)
    expect(title(tree)).toBe('Filter')
    expect(onDismiss).not.toHaveBeenCalled()
    await pressChip(tree, 'ended', 'On a day')
    await act(async () =>
      tree.root
        .find((n) => String(n.type) === 'Pressable' && n.props.accessible === false)
        .props.onPress()
    )
    expect(onDismiss).toHaveBeenCalledTimes(1)
    await act(async () => tree.root.find((n) => String(n.type) === 'ReopenProbe').props.onPress())
    expect(title(tree)).toBe('Filter')
  })

  it('back from day mode puts the sheet and the Tag box back at their scroll offsets', async () => {
    const { tree } = await renderSheet()
    const scrollOf = (id: string): ReactTestInstance =>
      tree.root.find((n) => String(n.type) === 'ScrollView' && n.props.testID === id)
    const scrollTo = (id: string, y: number): Promise<void> =>
      act(async () => scrollOf(id).props.onScroll({ nativeEvent: { contentOffset: { y } } }))
    await scrollTo('dialog-body', 300)
    await scrollTo('filter-box-tag-scroll', 64)
    await pressChip(tree, 'ended', 'On a day')
    // The body stays mounted, hidden; the scrolls it reports while hidden are clamps, not the operator's.
    const main = tree.root.find(
      (n) => String(n.type) === 'View' && n.props.testID === 'filter-main'
    )
    expect(main.props.style.display).toBe('none')
    await scrollTo('dialog-body', 0)
    await scrollTo('filter-box-tag-scroll', 0)
    await press(tree, WORDS.cancel)
    expect(scrolls).toEqual(
      expect.arrayContaining([
        { id: 'dialog-body', y: 300, animated: false },
        { id: 'filter-box-tag-scroll', y: 64, animated: false }
      ])
    )
  })

  it('the Tag box is surfHi, at most 192 dp, scrolls on its own and fades only while more is below', async () => {
    const { tree } = await renderSheet()
    const box = tree.root.find(
      (n) => String(n.type) === 'View' && n.props.testID === 'filter-box-tag'
    )
    expect(box.props.style.backgroundColor).toBe(darkColors.surfHi)
    expect(box.props.style.maxHeight).toBe(192)
    const scroll = box.find((n) => String(n.type) === 'ScrollView')
    expect(scroll.props.nestedScrollEnabled).toBe(true)
    const fades = (): number =>
      box.findAll((n) => String(n.type) === 'View' && n.props.testID === 'filter-box-fade').length
    await act(async () => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: 96 } } })
      scroll.props.onContentSizeChange(0, 96)
    })
    expect(fades()).toBe(0)
    await act(async () => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: 192 } } })
      scroll.props.onContentSizeChange(0, 400)
    })
    expect(fades()).toBe(1)
    await act(async () =>
      scroll.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 208 },
          layoutMeasurement: { height: 192 },
          contentSize: { height: 400 }
        }
      })
    )
    expect(fades()).toBe(0)
  })
})

describe('Past sessions screen with filters (I21)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    windowSize.value = { width: 800, height: 1280 }
    focusCalls.length = 0
    scrolls.length = 0
    usePastFiltersStore.setState({ byWorkspace: {} })
    usePastStore.setState({ changed: 0 })
    useTagsStore.getState().apply([tag('t1', null), tag('t2', 'w')])
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useWorkspaceStore.setState({
      workspaces: [
        { id: 'w', name: 'Personal', color: 'slate', active: true },
        { id: 'v', name: 'Work', color: 'teal', active: false }
      ],
      picked: null
    })
    useNavStore.setState({ route: { name: 'past' } })
  })
  afterEach(() => {
    for (const t of mounted.splice(0)) act(() => t.unmount())
    resetReanimated()
    useTagsStore.getState().clear()
    vi.useRealTimers()
  })

  it('filters are per workspace: set in A, not in B, back in A again', async () => {
    const tree = await renderScreen()
    await act(async () => filterButton(tree).props.onPress())
    await press(tree, 'name-t1, Global')
    await press(tree, WORDS.done)
    expect(filterButton(tree).props.accessibilityLabel).toBe('Filter, 1 on')
    await act(async () => useWorkspaceStore.setState({ picked: 'v' }))
    expect(filterButton(tree).props.accessibilityLabel).toBe('Filter')
    await act(async () => useWorkspaceStore.setState({ picked: 'w' }))
    expect(filterButton(tree).props.accessibilityLabel).toBe('Filter, 1 on')
  })

  it('a change of the shown workspace closes the sheet, and it does not reopen on the way back', async () => {
    const tree = await renderScreen()
    const headers = (): string[] =>
      tree.root
        .findAll((n) => String(n.type) === 'Text' && n.props.accessibilityRole === 'header')
        .map((n) => [n.props.children].flat().join(''))
    await act(async () => filterButton(tree).props.onPress())
    expect(headers()).toContain('Filter')
    await act(async () => useWorkspaceStore.setState({ picked: 'v' }))
    await act(async () => finishAnimations())
    await act(async () => useWorkspaceStore.setState({ picked: 'w' }))
    await act(async () => finishAnimations())
    expect(headers()).not.toContain('Filter')
  })

  it('Clear all empties the four types and keeps the search', async () => {
    usePastFiltersStore.getState().set('w', {
      ...NO_FILTERS,
      tagIds: ['t1'],
      folders: ['/w/api'],
      launched: { kind: 'preset', range: '7d' },
      ended: { kind: 'on', day: '2026-12-08' }
    })
    const tree = await renderScreen()
    const search = (): ReactTestInstance =>
      tree.root.find(
        (n) => String(n.type) === 'TextInput' && n.props.accessibilityLabel === WORDS.search
      )
    await act(async () => search().props.onChangeText('al'))
    await act(async () => filterButton(tree).props.onPress())
    await press(tree, WORDS.clearAll)
    const f = usePastFiltersStore.getState().get('w')
    expect([f.tagIds, f.folders, f.launched, f.ended]).toEqual([[], [], null, null])
    expect(search().props.value).toBe('al')
  })

  it('a deleted tag leaves the filter: no pill, not counted, no row hidden by it', async () => {
    usePastFiltersStore.getState().set('w', { ...NO_FILTERS, tagIds: ['t1'] })
    const tree = await renderScreen()
    expect(filterButton(tree).props.accessibilityLabel).toBe('Filter, 1 on')
    expect(texts(tree)).toContain('1 shown · 2 hidden')
    await act(async () => useTagsStore.getState().apply([tag('t2', 'w')]))
    expect(filterButton(tree).props.accessibilityLabel).toBe('Filter')
    expect(
      pressables(tree).some((n) => n.props.accessibilityLabel === 'Remove the name-t1 tag filter')
    ).toBe(false)
    expect(texts(tree)).not.toContain('1 shown · 2 hidden')
  })

  it('draws a removable pill per filter: tags in catalog order, then folder and time pills', async () => {
    usePastFiltersStore.getState().set('w', {
      ...NO_FILTERS,
      tagIds: ['t2', 't1'],
      folders: ['/w/web', '/w/api'],
      ended: { kind: 'preset', range: '7d' }
    })
    const tree = await renderScreen()
    const pills = tree.root
      .find((n) => String(n.type) === 'ScrollView' && n.props.testID === 'active-filters')
      .findAll((n) => String(n.type) === 'Pressable')
      .map((n) => n.props.accessibilityLabel)
    expect(pills).toEqual([
      'Remove the name-t1 tag filter',
      'Remove the name-t2 tag filter',
      'Remove the folder filter',
      'Remove the ended filter'
    ])
    expect(texts(tree)).toEqual(
      expect.arrayContaining(['Folder is any of api, web', 'Ended in last 7 days'])
    )
  })

  it('after a removal TalkBack focus moves to the next pill, then to Filter when none is left', async () => {
    usePastFiltersStore.getState().set('w', {
      ...NO_FILTERS,
      tagIds: ['t1'],
      ended: { kind: 'preset', range: 'today' }
    })
    const tree = await renderScreen()
    await press(tree, 'Remove the name-t1 tag filter')
    expect(usePastFiltersStore.getState().get('w').tagIds).toEqual([])
    expect(focusCalls.at(-1)).toEqual({ label: 'Remove the ended filter', testID: undefined })
    await press(tree, 'Remove the ended filter')
    expect(usePastFiltersStore.getState().get('w').ended).toBeNull()
    expect(focusCalls.at(-1)).toEqual({ label: 'Filter, 2 on', testID: 'past-filter' })
  })
})
