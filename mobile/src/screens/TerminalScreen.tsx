// One session's terminal (spec §9, owner pick "Terminal A"): the top bar (with Files while claude
// offered this terminal any file, mockup G, its badge counting the open offers not yet saved; and
// Attach, mockup B),
// the xterm page (with a Copy button floating over it while text is selected by a long-press), the
// compose box while an attachment is pending (mockup D), a thin Deny/Allow strip while a permission
// prompt waits, one scrolling row of extra keys, then the system keyboard. Back (button or gesture)
// returns to the list and the view sends `view {terminalId: null}`.
//
// Under the top bar, the `Chat` / `Terminal` switch (spec 2026-12-16 "Phone" One screen, two views;
// D45, I15, I20): the mode is kept per terminal in `navStore`. In Chat mode `ChatLayer` is an opaque
// layer drawn OVER everything below the switch; what lies under it stays mounted at its size, with
// pointer events off and hidden from TalkBack, so the terminal stays attached and its `view` (and so
// the pty size) never changes. Switching to Chat first closes the keyboard (E28), and while Chat
// shows no key reaches the pty (I15). The keyboard of Chat is the layer's to make room for: this
// screen's room is off in Chat, and until that keyboard is gone (spec 2026-12-22 "Phone", R8). The
// Chat view's store entry lives as long as this screen. The card is the LAST one for the terminal
// (`selectByTerminal`), so during a `/clear` the title, the status and the Chat status row name one
// session (I21).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Keyboard, KeyboardAvoidingView, View } from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { ChatLayer } from '../chat/ChatLayer'
import { chatKey, useChatStore, type ChatMode } from '../chat/chatStore'
import { WORDS } from '../copy'
import attachPng from '../../assets/icons/attach.png'
import backPng from '../../assets/icons/back.png'
import chatPng from '../../assets/icons/chat.png'
import downloadPng from '../../assets/icons/download.png'
import morePng from '../../assets/icons/more.png'
import terminalPng from '../../assets/icons/terminal.png'
import { uploadFile } from '../connection/files'
import { useConnectionStore } from '../connection/state'
import { CopyStrip } from '../terminal/CopyStrip'
import { ApprovalStrip, ExtraKeys } from '../terminal/ExtraKeys'
import { applyModifiers, NO_MODIFIERS, toggleModifier, type Modifiers } from '../terminal/keys'
import { TerminalView } from '../terminal/TerminalView'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { SegmentedButton } from '../ui/SegmentedButton'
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
import { screenStatusLine, showsApproval, subtitleTone } from './sessionModel'
import { useAction } from './useAction'
import { useBack } from './useBack'
import { useKeyboardOpen } from './useKeyboardOpen'

export function TerminalScreen({ terminalId }: { terminalId: string }): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const client = useClient()
  const state = useConnectionStore((s) => s.state)
  const session = useBoardStore((s) => selectByTerminal(s.sessions, terminalId))
  const back = useNavStore((s) => s.back)
  const mode = useNavStore((s) => s.modeFor(terminalId))
  const setNavMode = useNavStore((s) => s.setMode)
  const chat = mode === 'chat'
  const keyboardOpen = useKeyboardOpen()
  /** A keyboard seen in Chat and not yet gone: this screen makes no room for it. */
  const [chatKeyboard, setChatKeyboard] = useState(false)
  if (chat && keyboardOpen && !chatKeyboard) setChatKeyboard(true)
  if (!keyboardOpen && chatKeyboard) setChatKeyboard(false)
  const target = useMemo((): ChatTarget => ({ kind: 'live', terminalId }), [terminalId])
  const key = chatKey(target)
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

  useEffect(() => {
    useChatStore.getState().open(key, target, client)
    return () => useChatStore.getState().close(key)
  }, [key, target, client])
  // After `open` (effects run in order): the entry pulls when Chat shows and it is stale.
  useEffect(() => useChatStore.getState().setMode(key, mode), [key, mode])

  const switchMode = (next: ChatMode): void => {
    // The compose box gives up the keyboard before the Chat layer covers it (E28); a keyboard the
    // terminal page holds closes through `TerminalView`'s `covered` (a page `blur`).
    if (next === 'chat') Keyboard.dismiss()
    setNavMode(terminalId, next)
  }

  useBack(
    useCallback(() => {
      back()
      return true
    }, [back])
  )

  const connected = state === 'connected'
  const inputOn = connected && !exited

  // Nothing reaches the pty while Chat covers the terminal (I15), not even a key the page's own
  // keyboard still held. `inputOn` itself stays as it was, so nothing under the layer (the Allow and
  // Deny strip) mounts or unmounts and changes the terminal's size on a switch (I20).
  const send = useCallback(
    (data: string): boolean => inputOn && !chat && client.send({ type: 'input', terminalId, data }),
    [client, terminalId, inputOn, chat]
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

  const subtitle = screenStatusLine(state, session)

  const exitPanel = exited ? (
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
  ) : null

  return (
    <KeyboardAvoidingView
      behavior="padding"
      enabled={!chat && !chatKeyboard}
      style={{ flex: 1, backgroundColor: c.bg }}
    >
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
      <View style={{ paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <SegmentedButton
          testID="chat-mode-switch"
          options={[
            { value: 'chat', label: WORDS.chat, icon: chatPng },
            { value: 'terminal', label: WORDS.terminal, icon: terminalPng }
          ]}
          value={mode}
          onChange={switchMode}
        />
      </View>
      <View style={{ flex: 1 }}>
        {/* Under the Chat layer: kept mounted at its size, unreachable while Chat shows (I15, I20). */}
        <View
          style={{ flex: 1 }}
          pointerEvents={chat ? 'none' : 'auto'}
          importantForAccessibility={chat ? 'no-hide-descendants' : 'auto'}
        >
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
              covered={chat}
            />
            {selection !== '' ? (
              <CopyStrip key={selection} text={selection} onDone={selectionCopied} />
            ) : null}
          </View>
          {exitPanel}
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
        </View>
        {chat ? (
          <ChatLayer
            terminalId={terminalId}
            target={target}
            exitPanel={exitPanel}
            onTerminal={() => switchMode('terminal')}
          />
        ) : null}
      </View>
      <View style={{ height: insets.bottom, backgroundColor: c.surf }} />
      <AttachSheet
        visible={attaching}
        onClose={() => setAttaching(false)}
        onPick={(files) => {
          // Progress and a failure line draw in the compose box, under the Chat layer: a pick that
          // lands while Chat shows switches to Terminal so they can be seen (Attach stays in the
          // top bar in both modes).
          if (chat) switchMode('terminal')
          void startUploads(terminalId, files, uploadFile)
        }}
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
