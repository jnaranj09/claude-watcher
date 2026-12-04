// The session list, "B" (owner, device pass D6): one scrolling list under a heading per board column
// with its count, no tabs. Needs you sessions are large gold cards that show the pending command;
// Working and Idle are compact rows. One workspace at a time: the layers icon on the left, or the
// workspace name beside it, opens the switcher (a sheet), and its corner dot shows the top status in the OTHER workspaces (gold Needs
// you, blue Working, grey Idle); each sheet row shows its workspace's count pills.
// Connected is a pill in the bar (only its dot in a compact window). While the desktop does not
// answer the body shows no sessions, only
// `Sessions show here when the desktop answers.` under the banner card: a status is never shown as
// live. Pulling the list down resyncs from the desktop (`PullScroll`); a failed pull shows a Banner
// with `Try again` until a snapshot lands, a new pull starts, or the desktop stops answering.
import { useEffect, useRef, useState } from 'react'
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
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { space, windowClass } from '../ui/tokens'
import { selectColumn, useBoardStore } from './boardStore'
import { useClient } from './ClientContext'
import { ConnectionBanner } from './ConnectionBanner'
import { LaunchSheet } from './LaunchSheet'
import { useNavStore } from './navStore'
import { loadWorkspaces } from './remoteData'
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
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const picked = useWorkspaceStore((s) => s.picked)
  const [workspaceSheet, setWorkspaceSheet] = useState(false)
  const [launchSheet, setLaunchSheet] = useState(false)
  const [actionsFor, setActionsFor] = useState<RemoteSession | null>(null)
  const open = useNavStore((s) => s.open)
  const pullRef = useRef<PullScrollHandle>(null)
  const [pullFailed, setPullFailed] = useState(false)
  // Counts the snapshots applied: a new one ends a failed pull (PullScroll `reset`).
  const snapshotSeq = useBoardStore((s) => s.snapshotSeq)

  // A disconnect unmounts the list, which drops the failed pull: the Banner must not return on reconnect.
  const [seenState, setSeenState] = useState(state)
  if (seenState !== state) {
    setSeenState(state)
    if (state !== 'connected') setPullFailed(false)
  }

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
  // No manual memo: the React Compiler memoizes this render, and a `useMemo` here clashed with the
  // plain calls below that read the same `workspaceId` (react-hooks/preserve-manual-memoization).
  const columns = Object.fromEntries(
    COLUMN_ORDER.map((key) => [key, selectColumn(sessions, key, workspaceId)])
  ) as Record<ColumnKey, RemoteSession[]>
  const byWorkspace = countsByWorkspace(sessions)
  const elsewhere = elsewhereStatus(byWorkspace, workspaceId)
  const shownName = workspace?.name ?? WORDS.sessions
  const switcherLabel = WORDS.switcherLabel(WORDS.workspaces, shownName, elsewhere)
  const connected = state === 'connected'
  const now = useNow()
  const workspaceName = (s: RemoteSession): string | null =>
    workspaces.find((w) => w.id === s.workspaceId)?.name ?? null
  const empty = COLUMN_ORDER.every((key) => columns[key].length === 0)

  const row = (session: RemoteSession, key: ColumnKey): React.JSX.Element => {
    const label = `${cardLabel(session, workspaceName(session), now)}. ${WORDS.openTerminal}`
    const command = pendingCommand(session)
    return (
      <View
        key={session.id}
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
            onPress={() => open(session.terminalId)}
          />
        ) : (
          <View style={{ flex: 1 }}>
            <ListItem
              title={session.sessionName}
              supporting={workspaceName(session) ?? session.projectPath}
              meta={ageLabel(session.enteredColumnAt, now)}
              leading={<StatusMark status={statusOf(session)} />}
              accessibilityLabel={label}
              onPress={() => open(session.terminalId)}
            />
          </View>
        )}
        <IconButton
          icon={morePng}
          label={`${WORDS.moreActions}: ${session.sessionName}`}
          onPress={() => setActionsFor(session)}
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
          contentContainerStyle={{
            paddingBottom: space.xxl,
            gap: space.sm,
            ...(empty ? { flexGrow: 1 } : {})
          }}
        >
          {empty ? <EmptyState icon="idle" text={WORDS.emptyColumn} /> : null}
          {COLUMN_ORDER.filter((key) => columns[key].length > 0).map((key) => (
            <View key={key} style={{ gap: space.sm }}>
              <SectionHeader
                label={columnLabel(key)}
                count={columns[key].length}
                tone={key === 'needs-you' ? 'needsInk' : 'onVar'}
              />
              {columns[key].map((session) => row(session, key))}
            </View>
          ))}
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
