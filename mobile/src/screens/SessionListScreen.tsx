// The session list, "B" (owner, device pass D6): one scrolling list under a heading per board column
// with its count, no tabs. Needs you sessions are large cards with a gold border that show the pending command;
// Working and Idle are compact rows. One workspace at a time: the layers icon on the left, or the
// workspace name beside it, opens the switcher (a sheet), and its corner dot shows the top status in the OTHER workspaces (gold Needs
// you, blue Working, grey Idle); each sheet row shows its workspace's count pills.
// Connected is a pill in the bar (only its dot in a compact window). While the desktop does not
// answer the body shows no sessions, only
// `Sessions show here when the desktop answers.` under the banner card: a status is never shown as
// live. Pulling the list down resyncs from the desktop (`PullScroll`); a failed pull shows a Banner
// with `Try again` until a snapshot lands, a new pull starts, or the desktop stops answering.
// Card motion (phone-motion D4): the rows are one flat keyed list (`listEntries`), so a card that
// changes column moves instead of mounting again; the first show after start or a reconnect
// staggers the cards in (`staggerShown`), any other mount shows them at once; a card that moves into
// Needs you pops; and while a finger is down on a row the list renders a frozen copy, so nothing
// moves, arrives or leaves under it until the finger lifts.
import { useEffect, useRef, useState } from 'react'
import Animated, {
  Easing,
  FadeInDown,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring
} from 'react-native-reanimated'
import addPng from '../../assets/icons/add.png'
import historyPng from '../../assets/icons/history.png'
import morePng from '../../assets/icons/more.png'
import workspacesPng from '../../assets/icons/workspaces.png'
import { useWindowDimensions, View } from 'react-native'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { Banner } from '../ui/Banner'
import { ConnectedPill } from '../ui/ConnectedPill'
import { CountPill } from '../ui/CountPill'
import { EmptyState } from '../ui/EmptyState'
import { SectionHeader } from '../ui/SectionHeader'
import { Dialog } from '../ui/Dialog'
import { IconButton } from '../ui/IconButton'
import { ListItem } from '../ui/ListItem'
import { NeedsCard } from '../ui/NeedsCard'
import { PullScroll, type PullScrollHandle } from '../ui/PullScroll'
import { StatusMark } from '../ui/StatusMark'
import { TagChipRow, tagsA11ySuffix } from '../ui/TagChip'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { motion, space, windowClass } from '../ui/tokens'
import { selectColumn, useBoardStore } from './boardStore'
import { useClient } from './ClientContext'
import { ConnectionBanner } from './ConnectionBanner'
import { LaunchSheet } from './LaunchSheet'
import { columnsById, entryDelay, listEntries, poppedIds, type Columns } from './listItems'
import { useNavStore } from './navStore'
import { loadWorkspaces } from './remoteData'
import { selectChipTags, useTagsStore } from './tagsStore'
import { useNow } from './useNow'
import { SessionActions } from './SessionActions'
import {
  ageLabel,
  cardLabel,
  columnLabel,
  COLUMN_ORDER,
  pendingCommand,
  statusOf,
  type ColumnKey
} from './sessionModel'
import { shownWorkspace, useWorkspaceStore } from './workspaceStore'
import { countsByWorkspace, countsOf, elsewhereStatus, STATUS_ORDER } from './workspaceCounts'
import type { RemoteSession } from '@shared/remote/protocol'

export function SessionListScreen(): React.JSX.Element {
  const c = useColors()
  // A compact window gives the top bar's room to the workspace name: the pill keeps only its dot.
  const compact = useWindowDimensions().width < windowClass.mediumMin
  const client = useClient()
  const state = useConnectionStore((s) => s.state)
  const sessions = useBoardStore((s) => s.sessions)
  const tags = useTagsStore((s) => s.tags)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const picked = useWorkspaceStore((s) => s.picked)
  const [workspaceSheet, setWorkspaceSheet] = useState(false)
  const [launchSheet, setLaunchSheet] = useState(false)
  const [actionsFor, setActionsFor] = useState<RemoteSession | null>(null)
  const open = useNavStore((s) => s.open)
  const pullRef = useRef<PullScrollHandle>(null)
  const [pullFailed, setPullFailed] = useState(false)
  // The pull's box is pushing the list down (`PullScroll` `onMovingChange`): no card runs a layout
  // animation meanwhile, or each would chase every frame's new place and trail the indicator.
  const [pullMoving, setPullMoving] = useState(false)
  // Counts the snapshots applied: a new one ends a failed pull (PullScroll `reset`).
  const snapshotSeq = useBoardStore((s) => s.snapshotSeq)

  // The press hold (D4, I3): the columns frozen at the first finger's press-in (`null` = live).
  // `presses` counts the fingers down, so lifting one of two keeps the hold.
  const [held, setHeld] = useState<Columns | null>(null)
  const presses = useRef(0)

  // A disconnect unmounts the list, which drops the failed pull: the Banner must not return on
  // reconnect. It also unmounts the pressed rows with no press-out, so it ends the hold, and the
  // scroll view mid-pull, so it ends the pull's move.
  const [seenState, setSeenState] = useState(state)
  if (seenState !== state) {
    setSeenState(state)
    if (state !== 'connected') {
      setPullFailed(false)
      setPullMoving(false)
      setHeld(null)
    }
  }
  useEffect(() => {
    if (state !== 'connected') presses.current = 0
  }, [state])

  // The workspaces come with the connection: load them each time the socket is welcomed.
  useEffect(() => {
    if (state !== 'connected') return
    let live = true
    void loadWorkspaces(client)
      .then((found) => {
        if (live) useWorkspaceStore.getState().set(found)
      })
      .catch(() => undefined) // the list still works for every workspace without the names
    return () => {
      live = false
    }
  }, [state, client])

  const workspace = shownWorkspace(workspaces, picked)
  const workspaceId = workspace?.id ?? null
  // A workspace switch remounts the rows (cards are just there, D4), with no press-out: a hold on
  // the old workspace's columns must not outlive it.
  const [seenWorkspace, setSeenWorkspace] = useState(workspaceId)
  if (seenWorkspace !== workspaceId) {
    setSeenWorkspace(workspaceId)
    setHeld(null)
  }
  useEffect(() => {
    presses.current = 0
  }, [workspaceId])
  // No manual memo: the React Compiler memoizes this render, and a `useMemo` here clashed with the
  // plain calls below that read the same `workspaceId` (react-hooks/preserve-manual-memoization).
  const columns = Object.fromEntries(
    COLUMN_ORDER.map((key) => [key, selectColumn(sessions, key, workspaceId)])
  ) as Columns
  // What the list shows: the frozen copy while a finger is down, so the empty state (and the
  // content's `flexGrow`) cannot appear above a held card either.
  const shown = held ?? columns
  const hold: Hold = {
    onPressIn: () => {
      presses.current += 1
      if (presses.current === 1) setHeld(columns)
    },
    onPressOut: () => {
      presses.current = Math.max(0, presses.current - 1)
      if (presses.current === 0) setHeld(null)
    }
  }
  const byWorkspace = countsByWorkspace(sessions)
  const elsewhere = elsewhereStatus(byWorkspace, workspaceId)
  const shownName = workspace?.name ?? WORDS.sessions
  const switcherLabel = WORDS.switcherLabel(WORDS.workspaces, shownName, elsewhere)
  const connected = state === 'connected'
  const now = useNow()
  const workspaceName = (s: RemoteSession): string | null =>
    workspaces.find((w) => w.id === s.workspaceId)?.name ?? null
  const empty = COLUMN_ORDER.every((key) => shown[key].length === 0)

  const row = (session: RemoteSession, key: ColumnKey): React.JSX.Element => {
    const label = `${cardLabel(session, workspaceName(session), now)}. ${WORDS.openTerminal}`
    const command = pendingCommand(session)
    // Each card draws its own tags by its own workspace (spec: Phone, Live list); none visible = no line.
    const chipTags = selectChipTags(tags, session.workspaceId, session.tagIds)
    const tagProps = {
      accessibilityTagsSuffix: tagsA11ySuffix(chipTags),
      ...(chipTags.length === 0 ? {} : { footer: <TagChipRow tags={chipTags} /> })
    }
    // A held card may show a session that left while the finger was down: a tap on it does
    // nothing, as when its row unmounted under the finger before the hold.
    const ifLive = (action: () => void) => (): void => {
      if (useBoardStore.getState().sessions[session.id] !== undefined) action()
    }
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          paddingRight: space.xs,
          paddingLeft: key === 'needs-you' ? space.lg : 0
        }}
      >
        {key === 'needs-you' ? (
          <NeedsCard
            status={WORDS.needsYou}
            name={session.sessionName}
            {...(command === null ? {} : { command })}
            age={ageLabel(session.enteredColumnAt, now)}
            accessibilityLabel={label}
            onPress={ifLive(() => open(session.terminalId))}
            {...tagProps}
            {...hold}
          />
        ) : (
          <View style={{ flex: 1 }}>
            <ListItem
              title={session.sessionName}
              supporting={workspaceName(session) ?? session.projectPath}
              meta={ageLabel(session.enteredColumnAt, now)}
              leading={<StatusMark status={statusOf(session)} />}
              accessibilityLabel={label}
              onPress={ifLive(() => open(session.terminalId))}
              {...tagProps}
              {...hold}
            />
          </View>
        )}
        <IconButton
          icon={morePng}
          label={`${WORDS.moreActions}: ${session.sessionName}`}
          onPress={ifLive(() => setActionsFor(session))}
          {...hold}
        />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={shownName}
        leading={{
          icon: workspacesPng,
          dot: elsewhere,
          label: switcherLabel,
          testID: 'workspace-switcher',
          onPress: () => setWorkspaceSheet(true)
        }}
        onTitlePress={() => setWorkspaceSheet(true)}
        {...(connected
          ? { trailingNode: <ConnectedPill label={WORDS.connected} compact={compact} /> }
          : {})}
        trailing={[
          {
            icon: historyPng,
            label: WORDS.pastSessions,
            onPress: () => useNavStore.getState().past()
          },
          { icon: addPng, label: WORDS.newSession, onPress: () => setLaunchSheet(true) }
        ]}
      />
      <ConnectionBanner />
      {connected && pullFailed ? (
        <Banner
          tone="error"
          lines={[WORDS.loadFailed]}
          actionLabel={WORDS.tryAgain}
          onAction={() => pullRef.current?.tryAgain()}
        />
      ) : null}
      {!connected ? (
        <EmptyState icon="noAnswer" text={WORDS.sessionsShowHere} />
      ) : (
        <PullScroll
          ref={pullRef}
          onRefresh={() => client.resync()}
          reset={snapshotSeq}
          onFailedChange={setPullFailed}
          onMovingChange={setPullMoving}
          contentContainerStyle={{
            paddingBottom: space.xxl,
            gap: space.sm,
            ...(empty ? { flexGrow: 1 } : {})
          }}
        >
          {empty ? <EmptyState icon="idle" text={WORDS.emptyColumn} /> : null}
          <SessionRows
            key={workspaceId ?? ''}
            columns={shown}
            held={held !== null || pullMoving}
            snapshotSeq={snapshotSeq}
            row={row}
          />
        </PullScroll>
      )}

      <Dialog
        visible={workspaceSheet}
        variant="sheet"
        title={WORDS.workspaces}
        onDismiss={() => setWorkspaceSheet(false)}
      >
        {workspaces.map((w) => {
          const counts = countsOf(byWorkspace, w.id)
          const total = counts.needs + counts.working + counts.idle
          return (
            <ListItem
              key={w.id}
              title={w.name}
              selected={w.id === workspace?.id}
              accessibilityLabel={WORDS.workspaceCounts(
                w.name,
                total,
                counts.working,
                counts.needs
              )}
              trailing={
                <View style={{ flexDirection: 'row', gap: space.md }}>
                  {STATUS_ORDER.filter((status) => counts[status] > 0).map((status) => (
                    <CountPill key={status} status={status} count={counts[status]} />
                  ))}
                </View>
              }
              onPress={() => {
                useWorkspaceStore.getState().pick(w.id)
                setWorkspaceSheet(false)
              }}
            />
          )
        })}
      </Dialog>
      <LaunchSheet visible={launchSheet} onClose={() => setLaunchSheet(false)} onLaunched={open} />
      <SessionActions
        session={actionsFor}
        onClose={() => setActionsFor(null)}
        onGone={() => undefined}
      />
    </View>
  )
}

/** A row's press handlers: a finger down on any of its pressables holds the whole list (D4). */
interface Hold {
  onPressIn: () => void
  onPressOut: () => void
}

// `enter()` is fresh per row: Reanimated's builder methods change the instance they are called on, so
// a shared one would carry one row's delay to the next. `leave` and `move` are never changed per row,
// so they are built once (Reanimated registers a prop again when its identity changes). None sets
// `reduceMotion` (D9: System).
const enter = (): FadeInDown =>
  FadeInDown.springify()
    .damping(motion.spring.damping)
    .stiffness(motion.spring.stiffness)
    .mass(motion.spring.mass)
const leave = FadeOut.duration(motion.exit).easing(Easing.in(Easing.ease))
const move = LinearTransition.springify()
  .damping(motion.spring.damping)
  .stiffness(motion.spring.stiffness)
  .mass(motion.spring.mass)

/** The list's rows and headers. It mounts with the scroll view (so a reconnect mounts it again) and
 *  owns the rest of the motion state: the previous columns for the pop and the stagger flag read
 *  at mount. `columns` is what the screen shows (the frozen copy during the press hold); `held`
 *  turns the cards' move off (the press hold, or a pull pushing the list down). */
function SessionRows({
  columns,
  held,
  snapshotSeq,
  row
}: {
  columns: Columns
  held: boolean
  snapshotSeq: number
  row: (session: RemoteSession, column: ColumnKey) => React.JSX.Element
}): React.JSX.Element {
  // Cards already shown once since start or the last `clear()`: this mount shows them at once.
  const [skipEntering] = useState(() => useBoardStore.getState().staggerShown)
  const staggerShown = useBoardStore((s) => s.staggerShown)
  const markStaggerShown = useBoardStore((s) => s.markStaggerShown)
  const entries = listEntries(columns)

  const hasCards = entries.length > 0
  useEffect(() => {
    if (hasCards && !staggerShown) markStaggerShown()
  }, [hasCards, staggerShown, markStaggerShown])

  // The pop: compare each render's columns with the last render of this mount. A snapshot (or a
  // mount) replaces the board, so it never pops.
  const pops = useRef(new Map<string, () => void>())
  const last = useRef<{ byId: Record<string, ColumnKey>; seq: number } | null>(null)
  const byId = columnsById(columns)
  useEffect(() => {
    const before = last.current
    last.current = { byId, seq: snapshotSeq }
    if (before === null || before.seq !== snapshotSeq) return
    for (const id of poppedIds(before.byId, byId)) pops.current.get(id)?.()
  }, [byId, snapshotSeq])
  const register = (id: string, pop: () => void): (() => void) => {
    pops.current.set(id, pop)
    return () => {
      if (pops.current.get(id) === pop) pops.current.delete(id)
    }
  }

  return (
    <LayoutAnimationConfig skipEntering={skipEntering}>
      {entries.map((entry, index) => (
        <MotionEntry
          key={entry.key}
          id={entry.key}
          entering={staggerShown ? enter() : enter().delay(entryDelay(index))}
          layout={held ? undefined : move}
          register={register}
        >
          {'session' in entry ? (
            row(entry.session, entry.column)
          ) : (
            <SectionHeader
              label={columnLabel(entry.column)}
              count={entry.count}
              tone={entry.column === 'needs-you' ? 'needsInk' : 'onVar'}
            />
          )}
        </MotionEntry>
      ))}
    </LayoutAnimationConfig>
  )
}

/** One row or header: enters, leaves and moves (D4); a row also pops when told to. */
function MotionEntry({
  id,
  entering,
  layout,
  register,
  children
}: {
  id: string
  entering: FadeInDown
  layout: LinearTransition | undefined
  register: (id: string, pop: () => void) => () => void
  children: React.ReactNode
}): React.JSX.Element {
  // Reanimated reads `entering` only when the view mounts: keep the one it mounted with.
  const [enteredWith] = useState(entering)
  const scale = useSharedValue(1)
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  useEffect(
    () =>
      register(id, () => {
        scale.value = withSequence(
          withSpring(motion.popScale, motion.spring),
          withSpring(1, motion.spring)
        )
      }),
    [id, register, scale]
  )
  return (
    <Animated.View
      testID={id}
      entering={enteredWith}
      exiting={leave}
      {...(layout === undefined ? {} : { layout })}
      style={popStyle}
    >
      {children}
    </Animated.View>
  )
}
