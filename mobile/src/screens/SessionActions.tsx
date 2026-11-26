// More actions for one session (spec §5, v1 actions): Rename, Mark seen, Archive, Delete (armed:
// `Confirm delete`, like the desktop). A sheet over the screen; each action is one remote command.
// A refused or failed command keeps the sheet open with one failure line.
import { useState } from 'react'
import { WORDS } from '../copy'
import type { RemoteSession } from '@shared/remote/protocol'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ListItem } from '../ui/ListItem'
import { TextField } from '../ui/TextField'
import { useClient } from './ClientContext'
import { archiveSession, deleteSession, markSeen, renameSession } from './remoteData'
import { useAction } from './useAction'

export interface SessionActionsProps {
  session: RemoteSession | null
  onClose: () => void
  /** The session left the board (archived or deleted): a terminal screen goes back to the list. */
  onGone: () => void
}

type Mode = 'menu' | 'rename' | 'delete'

export function SessionActions({
  session,
  onClose,
  onGone
}: SessionActionsProps): React.JSX.Element {
  const client = useClient()
  const action = useAction()
  const [mode, setMode] = useState<Mode>('menu')
  const [name, setName] = useState('')

  const close = (): void => {
    setMode('menu')
    action.clear()
    onClose()
  }
  const run = async (work: () => Promise<void>, gone = false): Promise<void> => {
    if (await action.run(work)) {
      close()
      if (gone) onGone()
    }
  }

  if (session === null) return <Dialog visible={false} title="" onDismiss={close} />
  const back = (): void => {
    setMode('menu')
    action.clear()
  }

  const actions =
    mode === 'rename' ? (
      <>
        <Button variant="text" label={WORDS.cancel} onPress={back} />
        <Button
          label={WORDS.rename}
          busy={action.busy}
          disabled={name.trim() === ''}
          onPress={() => void run(() => renameSession(client, session.id, name.trim()))}
        />
      </>
    ) : mode === 'delete' ? (
      <>
        <Button variant="text" label={WORDS.cancel} onPress={back} />
        <Button
          variant="deny"
          label={WORDS.confirmDelete}
          busy={action.busy}
          onPress={() =>
            void run(() => deleteSession(client, session.terminalId, session.id), true)
          }
        />
      </>
    ) : (
      <Button variant="text" label={WORDS.cancel} onPress={close} />
    )

  return (
    <Dialog visible variant="sheet" title={session.sessionName} onDismiss={close} actions={actions}>
      {action.failed ? <Banner tone="error" lines={[WORDS.actionFailed]} /> : null}
      {mode === 'rename' ? (
        <TextField label={WORDS.sessionName} value={name} onChangeText={setName} autoFocus />
      ) : mode === 'delete' ? null : (
        <>
          <ListItem
            title={WORDS.rename}
            onPress={() => {
              setName(session.sessionName)
              setMode('rename')
            }}
          />
          <ListItem
            title={WORDS.markSeen}
            onPress={() => void run(() => markSeen(client, session.id))}
          />
          <ListItem
            title={WORDS.archive}
            onPress={() => void run(() => archiveSession(client, session.terminalId), true)}
          />
          <ListItem title={WORDS.delete} onPress={() => setMode('delete')} />
        </>
      )}
    </Dialog>
  )
}
