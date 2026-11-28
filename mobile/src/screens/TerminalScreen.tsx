// One session's terminal (spec §9, owner pick "Terminal A"): the top bar (with Files while claude
// offered this terminal any file, mockup G, its badge counting the open offers not yet saved; and
// Attach, mockup B),
// the xterm page (with a Copy button floating over it while text is selected by a long-press), the
// compose box while an attachment is pending (mockup D), a thin Deny/Allow strip while a permission
// prompt waits, one scrolling row of extra keys, then the system keyboard. Back (button or gesture)
// returns to the list and the view sends `view {terminalId: null}`.
import { useCallback, useState } from 'react'
import { KeyboardAvoidingView, View } from 'react-native'
import { WORDS } from '../copy'
import attachPng from '../../assets/icons/attach.png'
import backPng from '../../assets/icons/back.png'
import downloadPng from '../../assets/icons/download.png'
import morePng from '../../assets/icons/more.png'
import { uploadFile } from '../connection/files'
import { useConnectionStore } from '../connection/state'
import { CopyStrip } from '../terminal/CopyStrip'
import { ApprovalStrip, ExtraKeys } from '../terminal/ExtraKeys'
import { applyModifiers, NO_MODIFIERS, toggleModifier, type Modifiers } from '../terminal/keys'
import { TerminalView } from '../terminal/TerminalView'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { TopBar } from '../ui/TopBar'
import { useSafeAreaInsets } from '../ui/insets'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import { AttachSheet } from './AttachSheet'
import { selectByTerminal, useBoardStore } from './boardStore'
import { useClient } from './ClientContext'
import { ComposeBox } from './ComposeBox'
import { startUploads } from './composeModel'
import { ConnectionBanner } from './ConnectionBanner'
import { FilesSheet } from './FilesSheet'
import { useNavStore } from './navStore'
import { useOffersStore } from './offersStore'
import { newInPlace } from './remoteData'
import { SessionActions } from './SessionActions'
import { columnLabel, showsApproval, subtitleTone } from './sessionModel'
import { useAction } from './useAction'
import { useBack } from './useBack'

export function TerminalScreen({ terminalId }: { terminalId: string }): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const client = useClient()
  const state = useConnectionStore((s) => s.state)
  const session = useBoardStore((s) => selectByTerminal(s.sessions, terminalId))
  const back = useNavStore((s) => s.back)
  const [exited, setExited] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [pageKey, setPageKey] = useState(0)
  const [restartKey, setRestartKey] = useState(0)
  const [mods, setMods] = useState<Modifiers>(NO_MODIFIERS)
  const [actions, setActions] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [filesOpen, setFilesOpen] = useState(false)
  const hasOffers = useOffersStore((s) => s.forTerminal(terminalId).length > 0)
  const pending = useOffersStore((s) => s.pendingCount(terminalId))
  // The text of a long-press selection in the page ('' = none), and a key that clears it there.
  const [selection, setSelection] = useState('')
  const [clearSelectionKey, setClearSelectionKey] = useState(0)
  const selectionCopied = useCallback(() => {
    setSelection('')
    setClearSelectionKey((k) => k + 1)
  }, [])
  const respawn = useAction()

  useBack(
    useCallback(() => {
      back()
      return true
    }, [back])
  )

  const connected = state === 'connected'
  const inputOn = connected && !exited

  const send = useCallback(
    (data: string): boolean => inputOn && client.send({ type: 'input', terminalId, data }),
    [client, terminalId, inputOn]
  )
  // `send` is RAW on purpose: the compose box's Send and Allow/Deny never take a latched modifier.
  // Typed on the soft keyboard: a latched Ctrl or Alt is used up by it.
  const type = useCallback(
    (data: string): void => {
      send(applyModifiers(data, mods))
      setMods(NO_MODIFIERS)
    },
    [send, mods]
  )
  // An extra key's chunk already carries the latch (`ExtraKeys` applies it, so a held arrow keeps
  // it for the whole hold); sending it uses the latch up.
  const sendKey = useCallback(
    (chunk: string): void => {
      send(chunk)
      setMods(NO_MODIFIERS)
    },
    [send]
  )

  const subtitle = !connected
    ? state === 'connecting'
      ? WORDS.connecting
      : WORDS.lastKnownScreen
    : session === undefined
      ? undefined
      : [columnLabel(session.column), session.pendingToolName]
          .filter((p) => p !== undefined && p !== '')
          .join(' · ')

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        small
        title={session?.sessionName ?? WORDS.sessions}
        {...(subtitle === undefined ? {} : { subtitle })}
        subtitleTone={session === undefined ? 'onVar' : subtitleTone(session.column, connected)}
        leading={{ icon: backPng, label: WORDS.backToSessions, onPress: back }}
        trailing={
          session === undefined
            ? []
            : [
                ...(hasOffers
                  ? [
                      {
                        icon: downloadPng,
                        label:
                          pending > 0
                            ? `${WORDS.filesFromClaude}, ${pending}`
                            : WORDS.filesFromClaude,
                        badge: pending,
                        onPress: () => setFilesOpen(true),
                        testID: 'files-from-claude'
                      }
                    ]
                  : []),
                { icon: attachPng, label: WORDS.attach, onPress: () => setAttaching(true) },
                { icon: morePng, label: WORDS.moreActions, onPress: () => setActions(true) }
              ]
        }
      />
      <ConnectionBanner />
      {unavailable ? (
        <Banner
          tone="error"
          lines={[WORDS.terminalUnavailable]}
          actionLabel={WORDS.tryAgain}
          onAction={() => {
            // A new page: it measures its screen again.
            setUnavailable(false)
            setPageKey((k) => k + 1)
          }}
        />
      ) : null}
      {/* The gap keeps the first row off the bar's edge: flush against it, it reads as covered. */}
      <View style={{ flex: 1, paddingTop: space.sm, backgroundColor: c.termBg }}>
        <TerminalView
          key={pageKey}
          terminalId={terminalId}
          client={client}
          connected={connected}
          exited={exited}
          restartKey={restartKey}
          onData={type}
          onExit={() => setExited(true)}
          onUnavailable={() => setUnavailable(true)}
          onSelection={setSelection}
          clearSelectionKey={clearSelectionKey}
        />
        {selection !== '' ? (
          <CopyStrip key={selection} text={selection} onDone={selectionCopied} />
        ) : null}
      </View>
      {exited ? (
        <View style={{ padding: space.sm, backgroundColor: c.surf }}>
          {respawn.failed ? <Banner tone="error" lines={[WORDS.actionFailed]} /> : null}
          <Button
            label={WORDS.newSession}
            busy={respawn.busy}
            disabled={!connected}
            onPress={() =>
              void respawn.run(async () => {
                await newInPlace(client, terminalId)
                setExited(false)
                setRestartKey((k) => k + 1)
              })
            }
          />
        </View>
      ) : null}
      <ComposeBox
        terminalId={terminalId}
        blocked={session?.status === 'NeedsPermission'}
        disabled={!inputOn}
        onSend={send}
      />
      {inputOn && showsApproval(session) ? <ApprovalStrip onSend={send} /> : null}
      <ExtraKeys
        mods={mods}
        onSend={sendKey}
        onToggle={(which) => setMods((m) => toggleModifier(m, which))}
        disabled={!inputOn}
      />
      <View style={{ height: insets.bottom, backgroundColor: c.surf }} />
      <AttachSheet
        visible={attaching}
        onClose={() => setAttaching(false)}
        onPick={(files) => void startUploads(terminalId, files, uploadFile)}
      />
      <FilesSheet visible={filesOpen} terminalId={terminalId} onClose={() => setFilesOpen(false)} />
      <SessionActions
        session={actions && session !== undefined ? session : null}
        onClose={() => setActions(false)}
        onGone={back}
      />
    </KeyboardAvoidingView>
  )
}
