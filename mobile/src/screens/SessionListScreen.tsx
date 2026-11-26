// The session list, "C with B's cards" (owner pick): one tab per board column with its count, one
// workspace at a time from the Workspaces sheet, Needs you as large gold cards that show the pending
// command, Working and Idle as compact rows. While the desktop does not answer, the rows are greyed
// (a dashed mark): a status is never shown as live.
import { useEffect, useMemo, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { Banner } from '../ui/Banner'
import { Dialog } from '../ui/Dialog'
import { IconButton } from '../ui/IconButton'
import { ListItem } from '../ui/ListItem'
import { NeedsCard } from '../ui/NeedsCard'
import { StatusMark } from '../ui/StatusMark'
import { Tabs, type TabSpec } from '../ui/Tabs'
import { Text } from '../ui/Text'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { shape, size, space } from '../ui/tokens'
import { selectColumn, useBoardStore } from './boardStore'
import { useClient } from './ClientContext'
import { isStale, noticeFor } from './connectionNotice'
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

function Placeholders(): React.JSX.Element {
  const c = useColors()
  return (
    <View accessibilityLabel={WORDS.connecting} style={{ gap: space.sm, padding: space.lg }}>
      {[0, 1, 2, 3].map((i) => (
        <View
          key={i}
          style={{ minHeight: size.listItemTwo, borderRadius: shape.md, backgroundColor: c.surfHi }}
        />
      ))}
    </View>
  )
}

export function SessionListScreen(): React.JSX.Element {
  const c = useColors()
  const client = useClient()
  const state = useConnectionStore((s) => s.state)
  const lastContactAt = useConnectionStore((s) => s.lastContactAt)
  const sessions = useBoardStore((s) => s.sessions)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const picked = useWorkspaceStore((s) => s.picked)
  const [tab, setTab] = useState<ColumnKey>('needs-you')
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
  const tabs: TabSpec[] = COLUMN_ORDER.map((key) => ({
    key,
    label: columnLabel(key),
    count: columns[key].length,
    ...(key === 'needs-you' ? { tone: 'needsInk' as const } : {})
  }))
  const notice = noticeFor(state, lastContactAt)
  const stale = isStale(state)
  const now = useNow()
  const workspaceName = (s: RemoteSession): string | null =>
    workspaces.find((w) => w.id === s.workspaceId)?.name ?? null
  const shown = columns[tab]

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={workspace?.name ?? WORDS.sessions}
        subtitle={state === 'connecting' ? WORDS.connecting : WORDS.workspaces}
        leading={{ glyph: '☰', label: WORDS.workspaces, onPress: () => setWorkspaceSheet(true) }}
        trailing={[{ glyph: '+', label: WORDS.newSession, onPress: () => setLaunchSheet(true) }]}
      />
      {notice !== null ? (
        <Banner
          tone={notice.tone}
          lines={notice.lines}
          actionLabel={WORDS.tryAgain}
          onAction={() => client.resume()}
          testID="connection-notice"
        />
      ) : null}
      <Tabs tabs={tabs} selected={tab} onSelect={(key) => setTab(key as ColumnKey)} />
      {state === 'connecting' ? (
        <Placeholders />
      ) : (
        <ScrollView contentContainerStyle={{ paddingVertical: space.sm, gap: space.sm }}>
          {shown.length === 0 ? (
            <View style={{ padding: space.lg }}>
              <Text variant="bodyMedium" tone="onVar">
                {WORDS.emptyColumn}
              </Text>
            </View>
          ) : null}
          {shown.map((session) => (
            <View
              key={session.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.sm,
                paddingRight: space.xs,
                paddingLeft: tab === 'needs-you' ? space.lg : 0
              }}
            >
              {tab === 'needs-you' && !stale ? (
                <NeedsCard
                  status={WORDS.needsYou}
                  name={session.sessionName}
                  {...(pendingCommand(session) === null
                    ? {}
                    : { command: pendingCommand(session) as string })}
                  age={ageLabel(session.enteredColumnAt, now)}
                  accessibilityLabel={`${cardLabel(session, workspaceName(session), now)}. ${WORDS.openTerminal}`}
                  onPress={() => open(session.terminalId)}
                />
              ) : (
                <View style={{ flex: 1 }}>
                  <ListItem
                    title={session.sessionName}
                    supporting={workspaceName(session) ?? session.projectPath}
                    meta={ageLabel(session.enteredColumnAt, now)}
                    leading={<StatusMark status={stale ? 'unknown' : statusOf(session)} />}
                    accessibilityLabel={`${cardLabel(session, workspaceName(session), now)}. ${WORDS.openTerminal}`}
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
