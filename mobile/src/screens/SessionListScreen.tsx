// The session list, "B" (owner, device pass D6): one scrolling list under a heading per board column
// with its count, no tabs. Needs you sessions are large gold cards that show the pending command;
// Working and Idle are compact rows. One workspace at a time: the title is the switcher (a sheet).
// Connected is a pill in the bar. While the desktop does not answer the body shows no sessions, only
// `Sessions show here when the desktop answers.` under the banner card: a status is never shown as
// live.
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { ConnectedPill } from '../ui/ConnectedPill'
import { EmptyState } from '../ui/EmptyState'
import { SectionHeader } from '../ui/SectionHeader'
import { Dialog } from '../ui/Dialog'
import { IconButton } from '../ui/IconButton'
import { ListItem } from '../ui/ListItem'
import { NeedsCard } from '../ui/NeedsCard'
import { StatusMark } from '../ui/StatusMark'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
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
import type { RemoteSession } from '@shared/remote/protocol'

export function SessionListScreen(): React.JSX.Element {
  const c = useColors()
  const client = useClient()
  const state = useConnectionStore((s) => s.state)
  const sessions = useBoardStore((s) => s.sessions)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const picked = useWorkspaceStore((s) => s.picked)
  const [workspaceSheet, setWorkspaceSheet] = useState(false)
  const [launchSheet, setLaunchSheet] = useState(false)
  const [actionsFor, setActionsFor] = useState<RemoteSession | null>(null)
  const open = useNavStore((s) => s.open)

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
  const columns = useMemo(
    () =>
      Object.fromEntries(
        COLUMN_ORDER.map((key) => [key, selectColumn(sessions, key, workspaceId)])
      ) as Record<ColumnKey, RemoteSession[]>,
    [sessions, workspaceId]
  )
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
          glyph="⋮"
          label={`${WORDS.moreActions}: ${session.sessionName}`}
          onPress={() => setActionsFor(session)}
        />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={workspace?.name ?? WORDS.sessions}
        titleAction={{ label: WORDS.workspaces, onPress: () => setWorkspaceSheet(true) }}
        {...(connected ? { trailingNode: <ConnectedPill label={WORDS.connected} /> } : {})}
        trailing={[{ glyph: '+', label: WORDS.newSession, onPress: () => setLaunchSheet(true) }]}
      />
      <ConnectionBanner />
      {!connected ? (
        <EmptyState icon="noAnswer" text={WORDS.sessionsShowHere} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: space.xxl, gap: space.sm }}>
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
        </ScrollView>
      )}

      <Dialog
        visible={workspaceSheet}
        variant="sheet"
        title={WORDS.workspaces}
        onDismiss={() => setWorkspaceSheet(false)}
      >
        {workspaces.map((w) => (
          <ListItem
            key={w.id}
            title={w.name}
            selected={w.id === workspace?.id}
            onPress={() => {
              useWorkspaceStore.getState().pick(w.id)
              setWorkspaceSheet(false)
            }}
          />
        ))}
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
