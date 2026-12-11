// More actions for one session (spec §5, v1 actions): Rename, Mark seen, Archive, Delete (armed:
// `Confirm delete`, like the desktop). A sheet over the screen; each action is one remote command.
// A refused or failed command keeps the sheet open with one failure line. `Tags` is a mode of the
// same sheet (spec 2026-12-10 phone tags): the checklist, `Done`; Android back returns to the menu.
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { AccessibilityInfo, findNodeHandle, type Pressable } from 'react-native'
import { WORDS } from '../copy'
import archivePng from '../../assets/icons/archive.png'
import deletePng from '../../assets/icons/delete.png'
import markSeenPng from '../../assets/icons/mark-seen.png'
import renamePng from '../../assets/icons/rename.png'
import tagPng from '../../assets/icons/tag.png'
import { liveTagRefusalCopy } from '@shared/copy/tagTerms'
import type { RemoteSession } from '@shared/remote/protocol'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ListItem } from '../ui/ListItem'
import { TextField } from '../ui/TextField'
import { useBoardStore } from './boardStore'
import { useClient } from './ClientContext'
import {
  archiveSession,
  deleteSession,
  markSeen,
  renameSession,
  tagLiveSession
} from './remoteData'
import { TagChecklist } from './TagChecklist'
import { useAction } from './useAction'

export interface SessionActionsProps {
  session: RemoteSession | null
  onClose: () => void
  /** The session left the board (archived or deleted): a terminal screen goes back to the list. */
  onGone: () => void
}

type Mode = 'menu' | 'rename' | 'delete' | 'tags'

export function SessionActions({
  session,
  onClose,
  onGone
}: SessionActionsProps): React.JSX.Element {
  const client = useClient()
  const action = useAction()
  const [mode, setMode] = useState<Mode>('menu')
  const [name, setName] = useState('')

  // The Tags mode follows the live session: its `tagIds` change by delta, and its removal closes the sheet.
  const live = useBoardStore((s) => (session === null ? undefined : s.sessions[session.id]))
  const gone = mode === 'tags' && session !== null && live === undefined

  const close = (): void => {
    fromTags.current = false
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

  // The session left the board while its Tags mode was open: tell the screen to close the sheet.
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  // A sheet with no session starts again at the menu (the next session must not open in Tags).
  if (session === null && (mode !== 'menu' || action.failed)) {
    setMode('menu')
    action.clear()
  }

  // Back from the Tags mode returns TalkBack to the `Tags` row (the mode's open is the Dialog's
  // `focusSubtitle`). A close (`Done`, the scrim) clears the flag: the sheet is going away.
  const tagsRow = useRef<ComponentRef<typeof Pressable>>(null)
  const fromTags = useRef(false)
  useEffect(() => {
    if (mode === 'menu' && fromTags.current) {
      const handle = findNodeHandle(tagsRow.current)
      if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle)
    }
    fromTags.current = mode === 'tags'
  }, [mode])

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
    ) : mode === 'tags' ? (
      <Button label={WORDS.done} onPress={close} />
    ) : (
      <Button variant="text" label={WORDS.cancel} onPress={close} />
    )

  return (
    <Dialog
      visible
      variant="sheet"
      title={session.sessionName}
      onDismiss={close}
      actions={actions}
      {...(mode === 'tags' ? { subtitle: WORDS.tagsRow, onBack: back, focusSubtitle: true } : {})}
    >
      {action.failed ? <Banner inset={false} tone="error" lines={[WORDS.actionFailed]} /> : null}
      {mode === 'rename' ? (
        <TextField label={WORDS.sessionName} value={name} onChangeText={setName} autoFocus />
      ) : mode === 'delete' ? null : mode === 'tags' ? (
        <TagChecklist
          sessionId={session.id}
          workspaceId={session.workspaceId}
          tagIds={(live ?? session).tagIds}
          write={(req) => tagLiveSession(client, req)}
          refusalCopy={liveTagRefusalCopy}
        />
      ) : (
        <>
          <ListItem
            title={WORDS.rename}
            icon={renamePng}
            onPress={() => {
              setName(session.sessionName)
              setMode('rename')
            }}
          />
          <ListItem
            title={WORDS.markSeen}
            icon={markSeenPng}
            onPress={() => void run(() => markSeen(client, session.id))}
          />
          <ListItem
            title={WORDS.tagsRow}
            icon={tagPng}
            focusRef={tagsRow}
            testID="session-actions-tags"
            onPress={() => setMode('tags')}
          />
          <ListItem
            title={WORDS.archive}
            icon={archivePng}
            onPress={() => void run(() => archiveSession(client, session.terminalId), true)}
          />
          <ListItem
            title={WORDS.delete}
            icon={deletePng}
            danger
            onPress={() => setMode('delete')}
          />
        </>
      )}
    </Dialog>
  )
}
