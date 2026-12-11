// The Past list's filter sheet (spec 2026-12-10 phone tags, "Phone": `FilterSheet`, Day mode; flows
// F4, F5): the desktop Past page's four types. Title `Filter`, the count line fixed under it; `Tag`
// and `Folder` each in their own box (at most `size.filterBox`, scrolling on its own, its bottom
// faded only while more rows are below), `Launched` and `Ended` as toggle chips (pressing the picked
// preset clears it). A pick applies at once (`usePastFiltersStore`). `Clear all` clears the four
// types, never the search; `Done` and the scrim close. A type with no values says `None yet.`
//
// `On a day` / `Since a day` open day mode, a mode of the same sheet: the day's title, the desktop's
// hint as the subtitle (TalkBack goes there), the `DayGrid` in the tight inset and `Cancel`. Back or
// `Cancel` return to the sheet, a pick returns with the chip reading `On Tue, Dec 8`, and TalkBack
// goes back to that chip; the scrim closes it all. A closed sheet opens again on the main mode.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { findNodeHandle, AccessibilityInfo, ScrollView, View, type Pressable } from 'react-native'
import {
  countLine,
  DAY_HINT,
  FILTER_LABEL,
  FILTER_TYPE_LABEL,
  TIME_RANGE_LABEL,
  timePickRowLabel
} from '@shared/copy/filterTerms'
import { folderOptions, pastView } from '@shared/filters/pastFilters'
import {
  effectiveFilters,
  NO_FILTERS,
  type SessionFilters,
  type TimePick,
  type TimeRange
} from '@shared/filters/sessionFilters'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import { WORDS } from '../copy'
import { Button } from '../ui/Button'
import { CheckRow } from '../ui/CheckRow'
import { Chip } from '../ui/Chip'
import { Dialog } from '../ui/Dialog'
import { TagChip } from '../ui/TagChip'
import { Text } from '../ui/Text'
import { useColors, withAlpha } from '../ui/theme'
import { shape, size, space } from '../ui/tokens'
import { DayGrid } from './DayGrid'
import { usePastFiltersStore } from './pastFiltersStore'
import { selectVisibleTags, useTagsStore } from './tagsStore'
import { useNow } from './useNow'

export interface FilterSheetProps {
  visible: boolean
  /** The shown workspace: its filters, and the tags it may offer. */
  workspaceId: string
  /** The loaded Past rows: the folders offered and the count line's total. */
  rows: RemotePastSession[]
  /** The screen's search, so the count line agrees with the list. */
  query: string
  onDismiss: () => void
}

type TimeType = 'launched' | 'ended'
type DayMode = 'on' | 'since'
type Mode = { kind: 'main' } | { kind: 'day'; type: TimeType; pick: DayMode }

const MAIN: Mode = { kind: 'main' }
const TIME_TYPES: readonly TimeType[] = ['launched', 'ended']
const PRESETS: readonly TimeRange[] = ['today', '7d', '30d']
const DAY_MODES: readonly DayMode[] = ['on', 'since']
/** The fade's bands, top (light) to bottom (strong), sharing `size.fade` evenly: no gradient
 *  dependency, the box's own colour at rising alpha. */
const FADE_ALPHAS = [0.25, 0.5, 0.75, 0.95] as const

type ChipRef = ComponentRef<typeof Pressable>

/** `Ended on a day`: the type word and the day row's words (`On a day` / `Since a day`). */
function dayTitle(type: TimeType, pick: DayMode): string {
  return `${FILTER_TYPE_LABEL[type]} ${timePickRowLabel(null, pick).toLowerCase()}`
}

/** A Tag or Folder box: `surfHi`, at most `size.filterBox`, its own scroll, fading its bottom only
 *  while more rows are below. */
function FilterBox({ testID, children }: { testID: string; children: ReactNode }) {
  const c = useColors()
  const [view, setView] = useState(0)
  const [content, setContent] = useState(0)
  const [offset, setOffset] = useState(0)
  const more = view > 0 && content - (offset + view) > 1
  return (
    <View
      testID={testID}
      style={{
        backgroundColor: c.surfHi,
        borderRadius: shape.md,
        maxHeight: size.filterBox,
        overflow: 'hidden'
      }}
    >
      <ScrollView
        nestedScrollEnabled
        scrollEventThrottle={16}
        onLayout={(e) => setView(e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => setContent(h)}
        onScroll={(e) => setOffset(e.nativeEvent.contentOffset.y)}
        contentContainerStyle={{ paddingHorizontal: space.lg }}
      >
        {children}
      </ScrollView>
      {more ? (
        <View
          testID="filter-box-fade"
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: size.fade }}
        >
          {FADE_ALPHAS.map((a) => (
            <View key={a} style={{ flex: 1, backgroundColor: withAlpha(c.surfHi, a) }} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="titleSmall" tone="onVar" accessibilityRole="header">
        {label}
      </Text>
      {children}
    </View>
  )
}

function NoneYet() {
  return (
    <Text variant="bodyMedium" tone="onVar">
      {WORDS.noneYet}
    </Text>
  )
}

const isPreset = (pick: TimePick | null, range: TimeRange): boolean =>
  pick !== null && pick.kind === 'preset' && pick.range === range

export function FilterSheet({
  visible,
  workspaceId,
  rows,
  query,
  onDismiss
}: FilterSheetProps): React.JSX.Element {
  const now = useNow()
  const tags = useTagsStore((s) => s.tags)
  const filters = usePastFiltersStore((s) => s.byWorkspace[workspaceId] ?? NO_FILTERS)
  const [mode, setMode] = useState<Mode>(MAIN)
  // A closed sheet opens again on its main mode.
  if (!visible && mode.kind !== 'main') setMode(MAIN)

  // Back from day mode puts TalkBack on the day chip that opened it; a close moves nothing.
  const dayChips = useRef<Record<string, ChipRef | null>>({})
  const fromDay = useRef<string | null>(null)
  useEffect(() => {
    if (mode.kind === 'day') {
      fromDay.current = `${mode.type}-${mode.pick}`
      return
    }
    const key = fromDay.current
    fromDay.current = null
    if (key === null || !visible) return
    const handle = findNodeHandle(dayChips.current[key] ?? null)
    if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle)
  }, [mode, visible])

  const write = (f: SessionFilters): void => usePastFiltersStore.getState().set(workspaceId, f)
  const visibleTags = selectVisibleTags(tags, workspaceId)
  const visibleTagIds = new Set(visibleTags.map((t) => t.id))
  const effective = effectiveFilters(filters, visibleTagIds)
  const shown = pastView({ rows, query, filters, visibleTagIds, now }).length
  const close = (): void => {
    fromDay.current = null
    onDismiss()
  }

  if (mode.kind === 'day') {
    const pick = filters[mode.type]
    return (
      <Dialog
        visible={visible}
        variant="sheet"
        title={dayTitle(mode.type, mode.pick)}
        subtitle={DAY_HINT[mode.pick]}
        focusSubtitle
        inset="tight"
        onDismiss={close}
        onBack={() => setMode(MAIN)}
        actions={<Button variant="text" label={WORDS.cancel} onPress={() => setMode(MAIN)} />}
      >
        <DayGrid
          value={pick !== null && pick.kind === mode.pick ? pick.day : null}
          now={now}
          onPick={(day) => {
            write({ ...filters, [mode.type]: { kind: mode.pick, day } })
            setMode(MAIN)
          }}
        />
      </Dialog>
    )
  }

  const toggleTag = (id: string): void =>
    write({
      ...filters,
      tagIds: effective.tagIds.includes(id)
        ? filters.tagIds.filter((t) => t !== id)
        : [...filters.tagIds, id]
    })
  const toggleFolder = (path: string): void =>
    write({
      ...filters,
      folders: filters.folders.includes(path)
        ? filters.folders.filter((p) => p !== path)
        : [...filters.folders, path]
    })
  // Folders from the loaded rows, plus a picked one whose records went (it stays, desktop rule).
  const folders = folderOptions([...rows, ...filters.folders.map((cwd) => ({ cwd }))])

  return (
    <Dialog
      visible={visible}
      variant="sheet"
      title={FILTER_LABEL}
      subtitle={countLine(shown, rows.length - shown)}
      dividedActions
      onDismiss={close}
      actions={
        <>
          <Button
            variant="text"
            label={WORDS.clearAll}
            onPress={() => usePastFiltersStore.getState().clearAll(workspaceId)}
          />
          <Button label={WORDS.done} onPress={close} />
        </>
      }
    >
      <Section label={FILTER_TYPE_LABEL.tag}>
        {visibleTags.length === 0 ? (
          <NoneYet />
        ) : (
          <FilterBox testID="filter-box-tag">
            {visibleTags.map((tag) => {
              const global = tag.workspaceId === null
              return (
                <CheckRow
                  key={tag.id}
                  label={tag.name}
                  content={<TagChip tag={tag} />}
                  checked={effective.tagIds.includes(tag.id)}
                  {...(global ? { endText: WORDS.global } : {})}
                  accessibilityLabel={global ? `${tag.name}, ${WORDS.global}` : tag.name}
                  onPress={() => toggleTag(tag.id)}
                />
              )
            })}
          </FilterBox>
        )}
      </Section>
      <Section label={FILTER_TYPE_LABEL.folder}>
        {folders.length === 0 ? (
          <NoneYet />
        ) : (
          <FilterBox testID="filter-box-folder">
            {folders.map((f) => (
              <CheckRow
                key={f.path}
                label={f.name}
                supporting={f.parent}
                checked={filters.folders.includes(f.path)}
                onPress={() => toggleFolder(f.path)}
              />
            ))}
          </FilterBox>
        )}
      </Section>
      {TIME_TYPES.map((type) => {
        const pick = filters[type]
        return (
          <Section key={type} label={FILTER_TYPE_LABEL[type]}>
            <View
              testID={`filter-${type}`}
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}
            >
              {PRESETS.map((range) => (
                <Chip
                  key={range}
                  toggle
                  label={TIME_RANGE_LABEL[range]}
                  selected={isPreset(pick, range)}
                  onPress={() =>
                    write({
                      ...filters,
                      [type]: isPreset(pick, range) ? null : { kind: 'preset', range }
                    })
                  }
                />
              ))}
              {DAY_MODES.map((dayMode) => (
                <Chip
                  key={dayMode}
                  toggle
                  label={timePickRowLabel(pick, dayMode)}
                  selected={pick !== null && pick.kind === dayMode}
                  focusRef={(node) => {
                    dayChips.current[`${type}-${dayMode}`] = node
                  }}
                  onPress={() => setMode({ kind: 'day', type, pick: dayMode })}
                />
              ))}
            </View>
          </Section>
        )
      })}
    </Dialog>
  )
}
