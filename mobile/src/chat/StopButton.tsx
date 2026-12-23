// Stop claude's turn (spec 2026-12-23 "Phone", "Texts"): the round button left of Send, drawn only
// while connected and the card is `Working`; main decides the rest. Busy from the tap until the card
// leaves Working, or `STOP_BUSY_MS` when it stays. An ok Stop still Working after that means claude
// started the next queued message. Keep it mounted while the box says a note: it owns the timer.
// It appears beside Send as the card turns Working, so for `STOP_ARM_MS` after that on this screen
// a press does nothing: a tap aimed near Send must not stop claude.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import stopPng from '../../assets/icons/stop.png'
import { WORDS } from '../copy'
import { RpcError } from '../connection/rpc'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { useClient } from '../screens/ClientContext'
import { ActionButton } from '../ui/ActionButton'
import { stopLine } from './chatInputLines'
import type { Notice } from './ChatNotice'

export const STOP_BUSY_MS = 2000
export const STOP_ARM_MS = 600

export interface StopButtonProps {
  terminalId: string
  /** The tap. */
  onStop: () => void
  /** What the Stop of the last tap says; not called when there is nothing to say. */
  onResult: (notice: Notice) => void
}

const isWorking = (terminalId: string): boolean =>
  selectByTerminal(useBoardStore.getState().sessions, terminalId)?.status === 'Working'

export function StopButton({
  terminalId,
  onStop,
  onResult
}: StopButtonProps): React.JSX.Element | null {
  const client = useClient()
  const connected = useConnectionStore((s) => s.state === 'connected')
  const working = useBoardStore(
    (s) => selectByTerminal(s.sessions, terminalId)?.status === 'Working'
  )
  const [busy, setBusy] = useState(false)
  if (busy && !working) setBusy(false)
  /** When a press starts to count. A screen opened on a Working card never waits. */
  const armedAt = useRef(0)
  const wasWorking = useRef(working)
  useLayoutEffect(() => {
    if (working && !wasWorking.current) armedAt.current = Date.now() + STOP_ARM_MS
    wasWorking.current = working
  }, [working])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** The last tap; an answer of an older one, or one that lands after unmount, says nothing. */
  const tap = useRef(0)
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      tap.current += 1
    },
    []
  )

  const stop = async (): Promise<void> => {
    if (Date.now() < armedAt.current) return
    const mine = ++tap.current
    setBusy(true)
    onStop()
    clearTimeout(timer.current)
    const windowOver = new Promise<void>((resolve) => {
      timer.current = setTimeout(() => {
        setBusy(false)
        resolve()
      }, STOP_BUSY_MS)
    })
    try {
      await client.request('chat.stop', { body: { terminalId } })
    } catch (error) {
      const line = stopLine(error instanceof RpcError ? error.code : 'internal')
      if (mine === tap.current && line !== null) onResult({ kind: 'failed', line })
      return
    }
    await windowOver
    if (mine === tap.current && isWorking(terminalId))
      onResult({ kind: 'plain', text: WORDS.stoppedNextStarted })
  }

  if (!connected || !working) return null
  return (
    <ActionButton
      icon={stopPng}
      label={WORDS.stop}
      tone="neutral"
      busy={busy}
      onPress={() => void stop()}
    />
  )
}
