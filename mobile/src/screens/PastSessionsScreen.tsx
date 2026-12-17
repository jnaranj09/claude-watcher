// Past sessions (spec 2026-12-01-phone-past-sessions "Phone"): the ended sessions of the workspace
// the list shows, newest end first (main sorts), narrowed by the name search AND the workspace's
// filters through the shared `pastView` (I13). Loads on mount, when the shown workspace changes, on
// a pull (`PullScroll`, the session list's pull), on `Try again` and on every `past.changed`
// (silent: the rows stay, M2); the pull indicator shows the first load and a pull. The top bar
// names the workspace it lists. Pinned above the list, shown only when there are rows to search:
// the search and the `Filter` button (its count: types on, a deleted tag not counted) that opens
// `FilterSheet`, one sideways row of removable pills per filter on (TalkBack moves to the next
// pill after a removal, or to `Filter` when none is left), and the count line while narrowed
// (spec 2026-12-10 phone tags, I21). Each row draws its tags, a trailing `Read` button (the
// conversation in the Chat view, `PastChatScreen`) and a ⋮ that opens `PastTagsSheet`. A tap resumes the record on the desktop (`past.open`, the desktop's own Open)
// and goes to its terminal. `already_open` goes to the live card's terminal when the board has it,
// else says so; any other refusal is one line and the list reloads, so a record that vanished goes
// away. While the desktop does not answer, no rows: only the line and the connection banner.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { AccessibilityInfo, findNodeHandle, ScrollView, View, type Pressable } from 'react-native'
import {
  countLine,
  FILTER_LABEL,
  FILTER_TYPE_LABEL,
  folderPillText,
  NO_PAST_MATCH,
  removeFilterLabel,
  timePillText
} from '@shared/copy/filterTerms'
import { folderOptions, pastView } from '@shared/filters/pastFilters'
import {
  activeFilterCount,
  clearType,
  effectiveFilters,
  NO_FILTERS,
  type SessionFilters
} from '@shared/filters/sessionFilters'
import { relativeEnded } from '@shared/pastSessionView'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Tag } from '@shared/schemas/tag'
import backPng from '../../assets/icons/back.png'
import filePng from '../../assets/icons/file.png'
import morePng from '../../assets/icons/more.png'
import { useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { EmptyState } from '../ui/EmptyState'
import { IconButton } from '../ui/IconButton'
import { ListItem } from '../ui/ListItem'
import { PullScroll } from '../ui/PullScroll'
import { TagChip, TagChipRow, tagsA11ySuffix } from '../ui/TagChip'
import { Text } from '../ui/Text'
import { TextField } from '../ui/TextField'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import { useBoardStore } from './boardStore'
import { useClient } from './ClientContext'
import { ConnectionBanner } from './ConnectionBanner'
import { FilterSheet } from './FilterSheet'
import { folderName } from './launchForm'
import { useNavStore } from './navStore'
import { isAlreadyOpen, pastOpenErrorLine } from './pastOpenError'
import { usePastFiltersStore } from './pastFiltersStore'
import { PastTagsSheet } from './PastTagsSheet'
import { usePastStore } from './pastStore'
import { loadPastSessions, openPastSession } from './remoteData'
import { selectChipTags, selectVisibleTags, useTagsStore } from './tagsStore'
import { useAction } from './useAction'
import { useBack } from './useBack'
import { useNow } from './useNow'
import { shownWorkspace, useWorkspaceStore } from './workspaceStore'

/** One load's answer, tagged with its workspace: an answer for another workspace is never shown
 *  (an older load's answer is dropped by the effect's `live` flag). */
type Loaded =
  | { workspaceId: string; rows: RemotePastSession[] }
  | { workspaceId: string; failed: true }

/** One removable pill of the active filters row: a picked tag, or one other type that is on. */
type Pill =
  | { key: string; tag: Tag; without(f: SessionFilters): SessionFilters }
  | { key: string; label: string; removeLabel: string; without(f: SessionFilters): SessionFilters }

const TIME_TYPES = ['launched', 'ended'] as const

/** The pills of the filters on, in order: each picked tag (catalog order, Global first), then one
 *  per other type. `visibleTags` are the shown workspace's tags; `f` is already `effectiveFilters`. */
function activePills(f: SessionFilters, visibleTags: Tag[]): Pill[] {
  const pills: Pill[] = visibleTags
    .filter((t) => f.tagIds.includes(t.id))
    .map((t) => ({
      key: `tag:${t.id}`,
      tag: t,
      without: (g) => ({ ...g, tagIds: g.tagIds.filter((id) => id !== t.id) })
    }))
  if (f.folders.length > 0) {
    pills.push({
      key: 'folder',
      label: folderPillText(folderOptions(f.folders.map((cwd) => ({ cwd }))).map((o) => o.name)),
      removeLabel: removeFilterLabel(FILTER_TYPE_LABEL.folder),
      without: (g) => clearType(g, 'folder')
    })
  }
  for (const type of TIME_TYPES) {
    const pick = f[type]
    if (pick === null) continue
    pills.push({
      key: type,
      label: timePillText(FILTER_TYPE_LABEL[type], pick),
      removeLabel: removeFilterLabel(FILTER_TYPE_LABEL[type]),
      without: (g) => clearType(g, type)
    })
  }
  return pills
}

export function PastSessionsScreen(): React.JSX.Element {
  const c = useColors()
  const client = useClient()
  const connected = useConnectionStore((s) => s.state) === 'connected'
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const picked = useWorkspaceStore((s) => s.picked)
  const workspace = shownWorkspace(workspaces, picked)
  const workspaceId = workspace?.id ?? null
  const back = useNavStore((s) => s.back)
  const openTerminal = useNavStore((s) => s.open)
  const readChat = useNavStore((s) => s.pastChat)
  const now = useNow()
  const pastChanged = usePastStore((s) => s.changed)
  const tags = useTagsStore((s) => s.tags)
  const filters = usePastFiltersStore((s) =>
    workspaceId === null ? NO_FILTERS : (s.byWorkspace[workspaceId] ?? NO_FILTERS)
  )
  /** The workspace whose filter sheet is open. A change of the shown workspace closes it, so it
   *  never reopens by itself on another workspace's list. */
  const [filterFor, setFilterFor] = useState<string | null>(null)
  if (filterFor !== null && filterFor !== workspaceId) setFilterFor(null)
  const [load, setLoad] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  /** Settles the pull's promise: by its load's answer, or when the workspace changes or the screen
   *  unmounts, so a pull is never left pending. */
  const settlePull = useRef<(() => void) | null>(null)
  const endPull = useCallback((): void => {
    settlePull.current?.()
    settlePull.current = null
  }, [])
  const [query, setQuery] = useState('')
  /** A refused Open's line. A change of the shown workspace clears it (below), so going back to
   *  the workspace it was refused in never shows it again. */
  const [refusal, setRefusal] = useState<string | null>(null)
  const [refusalWorkspace, setRefusalWorkspace] = useState(workspaceId)
  if (refusalWorkspace !== workspaceId) {
    setRefusalWorkspace(workspaceId)
    setRefusal(null)
  }
  /** The row whose Open runs (or ran last): busy while `opening.busy`, the others disabled. */
  const [tapped, setTapped] = useState<string | null>(null)
  const opening = useAction()
  /** The record whose Tags sheet is open (by id: the sheet follows the row's reloaded tags). */
  const [tagsFor, setTagsFor] = useState<string | null>(null)

  useBack(
    useCallback(() => {
      back()
      return true
    }, [back])
  )

  useEffect(() => {
    if (!connected || workspaceId === null) return
    let live = true

    loadPastSessions(client, workspaceId)
      .then(
        (rows) => {
          if (live) setLoaded({ workspaceId, rows })
        },
        () => {
          if (live) setLoaded({ workspaceId, failed: true })
        }
      )
      .finally(() => {
        if (live) endPull()
      })
    return () => {
      live = false
    }
  }, [client, connected, workspaceId, load, pastChanged, endPull])

  // A pull still waiting when the shown workspace changes, the desktop stops answering or the
  // screen unmounts ends there. (Not in the load effect: a pull's own reload re-runs that cleanup.)
  useEffect(() => endPull, [connected, workspaceId, endPull])

  const reload = (): void => setLoad((n) => n + 1)
  /** `PullScroll`'s refresh: reload and wait for that load's answer. Never rejects. */
  const pullReload = (): Promise<void> => {
    if (workspaceId === null) return Promise.resolve()
    endPull()
    return new Promise<void>((resolve) => {
      settlePull.current = resolve
      reload()
    })
  }
  const current = loaded !== null && loaded.workspaceId === workspaceId ? loaded : null
  const failed = current !== null && 'failed' in current
  const rows = current !== null && 'rows' in current ? current.rows : null
  const visibleTags = workspaceId === null ? [] : selectVisibleTags(tags, workspaceId)
  const visibleTagIds = new Set(visibleTags.map((t) => t.id))
  // A tag gone from the list (or out of scope) drops out here: no pill, not counted (I21).
  const effective = effectiveFilters(filters, visibleTagIds)
  const filterCount = activeFilterCount(effective)
  const shown = rows === null ? [] : pastView({ rows, query, filters, visibleTagIds, now })
  const narrowed = query.trim() !== '' || filterCount > 0
  const pills = activePills(effective, visibleTags)
  const pillKeys = pills.map((p) => p.key).join('\n')

  // After a pill's removal, TalkBack goes to the pill now in its place (the next one), the last one
  // when it was last, or to `Filter` when none is left. Runs when the pill list changed.
  const pillRefs = useRef<Record<string, ComponentRef<typeof Pressable> | null>>({})
  const filterRef = useRef<ComponentRef<typeof Pressable>>(null)
  const removedAt = useRef<number | null>(null)
  useEffect(() => {
    const at = removedAt.current
    if (at === null) return
    removedAt.current = null
    const keys = pillKeys === '' ? [] : pillKeys.split('\n')
    const key = keys[Math.min(at, keys.length - 1)]
    const node = key === undefined ? filterRef.current : (pillRefs.current[key] ?? null)
    const handle = findNodeHandle(node)
    if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle)
  }, [pillKeys])
  const sheetRecord = tagsFor === null ? undefined : rows?.find((r) => r.id === tagsFor)
  // The record left the list (it was opened, forgotten or trimmed): its sheet closes.
  if (tagsFor !== null && rows !== null && sheetRecord === undefined) setTagsFor(null)
  // The first load of a workspace shows the pull indicator: a progress mark with no word to type.
  const busy = connected && workspaceId !== null && current === null

  const openRow = (row: RemotePastSession): void => {
    setRefusal(null)
    setTapped(row.id)
    void opening.run(async () => {
      try {
        openTerminal(await openPastSession(client, row.id))
      } catch (err) {
        // The board keys its live sessions by id, the same id the record carries.
        const card = isAlreadyOpen(err) ? useBoardStore.getState().sessions[row.id] : undefined
        if (card !== undefined) {
          openTerminal(card.terminalId)
          return
        }
        // A refusal that comes back after the shown workspace changed belongs to no list on screen.
        const ws = useWorkspaceStore.getState()
        if (shownWorkspace(ws.workspaces, ws.picked)?.id !== workspaceId) return
        setRefusal(pastOpenErrorLine(err))
        if (!isAlreadyOpen(err)) reload()
      }
    })
  }

  // Every throw in the Open lands in the catch above, so `opening.failed` is never set: the line is
  // `refusal`.
  const empty =
    rows === null
      ? null
      : rows.length === 0
        ? WORDS.noPastInWorkspace
        : shown.length === 0
          ? NO_PAST_MATCH
          : null

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={WORDS.pastSessions}
        {...(workspace === null ? {} : { subtitle: workspace.name })}
        leading={{ icon: backPng, label: WORDS.backToSessions, onPress: back }}
      />
      <ConnectionBanner />
      {!connected ? (
        <EmptyState icon="noAnswer" text={WORDS.sessionsShowHere} />
      ) : (
        <>
          {failed ? (
            <Banner
              tone="error"
              lines={[WORDS.pastLoadFailed]}
              actionLabel={WORDS.tryAgain}
              onAction={() => {
                setLoaded(null)
                reload()
              }}
            />
          ) : null}
          {refusal !== null ? <Banner tone="error" lines={[refusal]} /> : null}
          {rows !== null && rows.length > 0 ? (
            <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <TextField label={WORDS.search} value={query} onChangeText={setQuery} />
                </View>
                <Button
                  variant="tonal"
                  label={FILTER_LABEL}
                  count={filterCount}
                  testID="past-filter"
                  focusRef={filterRef}
                  onPress={() => setFilterFor(workspaceId)}
                />
              </View>
              {pills.length > 0 ? (
                <ScrollView
                  horizontal
                  testID="active-filters"
                  contentContainerStyle={{ gap: space.sm, alignItems: 'center' }}
                >
                  {pills.map((pill, i) => {
                    const remove = (): void => {
                      if (workspaceId === null) return
                      removedAt.current = i
                      usePastFiltersStore.getState().set(workspaceId, pill.without(filters))
                    }
                    const focusRef = (node: ComponentRef<typeof Pressable> | null): void => {
                      pillRefs.current[pill.key] = node
                    }
                    return 'tag' in pill ? (
                      <TagChip
                        key={pill.key}
                        tag={pill.tag}
                        onRemove={remove}
                        focusRef={focusRef}
                      />
                    ) : (
                      <Chip
                        key={pill.key}
                        label={pill.label}
                        selected
                        removeLabel={pill.removeLabel}
                        onPress={remove}
                        focusRef={focusRef}
                      />
                    )
                  })}
                </ScrollView>
              ) : null}
              {narrowed ? (
                <Text variant="bodyMedium" tone="onVar" accessibilityLiveRegion="polite">
                  {countLine(shown.length, rows.length - shown.length)}
                </Text>
              ) : null}
            </View>
          ) : null}
          <PullScroll
            onRefresh={pullReload}
            busy={busy}
            contentContainerStyle={{
              paddingBottom: space.xxl,
              gap: space.sm,
              ...(empty !== null ? { flexGrow: 1 } : {})
            }}
          >
            {empty !== null ? <EmptyState icon="idle" text={empty} /> : null}
            {shown.map((row) => {
              const chipTags =
                workspaceId === null ? [] : selectChipTags(tags, workspaceId, row.tagIds)
              return (
                <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ListItem
                      title={row.name}
                      supporting={`${folderName(row.cwd)} · ${relativeEnded(row.endedAt, now)}`}
                      accessibilityHint={WORDS.open}
                      accessibilityTagsSuffix={tagsA11ySuffix(chipTags)}
                      {...(chipTags.length === 0 ? {} : { footer: <TagChipRow tags={chipTags} /> })}
                      busy={opening.busy && tapped === row.id}
                      disabled={opening.busy && tapped !== row.id}
                      onPress={() => {
                        if (!opening.busy) openRow(row)
                      }}
                    />
                  </View>
                  <IconButton
                    icon={filePng}
                    label={WORDS.readSession(row.name)}
                    disabled={opening.busy}
                    onPress={() => readChat(row.id, row.name, row.endedAt)}
                  />
                  <IconButton
                    icon={morePng}
                    label={`${WORDS.tagsRow}: ${row.name}`}
                    disabled={opening.busy}
                    onPress={() => setTagsFor(row.id)}
                  />
                </View>
              )
            })}
          </PullScroll>
          {rows !== null && workspaceId !== null ? (
            <FilterSheet
              visible={filterFor === workspaceId}
              workspaceId={workspaceId}
              rows={rows}
              query={query}
              onDismiss={() => setFilterFor(null)}
            />
          ) : null}
          {sheetRecord !== undefined && workspaceId !== null ? (
            <PastTagsSheet
              record={sheetRecord}
              workspaceId={workspaceId}
              onClose={() => setTagsFor(null)}
            />
          ) : null}
        </>
      )}
    </View>
  )
}
