// A Past session read in the Chat view (spec 2026-12-16 "Phone" Past read; D21, D22, R9): the top
// bar names the record and its end time, the body is `ChatView` of `{ kind: 'past', id }`, and
// `Open` resumes the record on the desktop through the Past screen's own path (`openPastSession`,
// its refusal lines, `already_open` to the live card's terminal). A past target is read once when
// the screen opens: no live updates. Back goes to the Past sessions list.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { relativeEnded } from '@shared/pastSessionView'
import backPng from '../../assets/icons/back.png'
import { WORDS } from '../copy'
import { useBoardStore } from '../screens/boardStore'
import { useClient } from '../screens/ClientContext'
import { ConnectionBanner } from '../screens/ConnectionBanner'
import { useNavStore } from '../screens/navStore'
import { isAlreadyOpen, pastOpenErrorLine } from '../screens/pastOpenError'
import { openPastSession } from '../screens/remoteData'
import { useAction } from '../screens/useAction'
import { useBack } from '../screens/useBack'
import { useNow } from '../screens/useNow'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import { chatKey, useChatStore } from './chatStore'
import { ChatView } from './ChatView'

export function PastChatScreen({
  id,
  title,
  endedAt
}: {
  id: string
  title: string
  endedAt: number
}): React.JSX.Element {
  const c = useColors()
  const client = useClient()
  const now = useNow()
  const openPast = useNavStore((s) => s.past)
  const openTerminal = useNavStore((s) => s.open)
  const target = useMemo((): ChatTarget => ({ kind: 'past', id }), [id])
  const key = chatKey(target)
  const opening = useAction()
  const [refusal, setRefusal] = useState<string | null>(null)

  useEffect(() => {
    const chat = useChatStore.getState()
    chat.open(key, target, client)
    chat.setMode(key, 'chat')
    return () => useChatStore.getState().close(key)
  }, [key, target, client])

  useBack(
    useCallback(() => {
      openPast()
      return true
    }, [openPast])
  )

  const open = (): void => {
    setRefusal(null)
    void opening.run(async () => {
      try {
        openTerminal(await openPastSession(client, id))
      } catch (err) {
        // The board keys its live sessions by id, the same id the record carries.
        const card = isAlreadyOpen(err) ? useBoardStore.getState().sessions[id] : undefined
        if (card !== undefined) {
          openTerminal(card.terminalId)
          return
        }
        setRefusal(pastOpenErrorLine(err))
      }
    })
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={title}
        subtitle={WORDS.pastSessionEnded(relativeEnded(endedAt, now))}
        leading={{ icon: backPng, label: WORDS.backToSessions, onPress: openPast }}
      />
      <ConnectionBanner />
      {refusal !== null ? <Banner tone="error" lines={[refusal]} /> : null}
      <View style={{ flex: 1 }}>
        <ChatView target={target} />
      </View>
      <View style={{ padding: space.lg, alignItems: 'center' }}>
        <Button label={WORDS.open} variant="tonal" busy={opening.busy} onPress={open} />
      </View>
    </View>
  )
}
