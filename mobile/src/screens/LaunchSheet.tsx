// Launch, "C: sheet over the list" (owner pick): template chips (the shown workspace's own and the
// global ones, plus `No template`: a plain claude in a folder, like the desktop's folder pick), the
// session name, and a Folder that is a dropdown of `folders.recent` or a typed path. The session
// lands in the shown workspace. Launch opens the new session's terminal.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { ApiTemplate } from '@shared/schemas/api'
import { WORDS } from '../copy'
import folderPng from '../../assets/icons/folder.png'
import typePathPng from '../../assets/icons/type-path.png'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Dialog } from '../ui/Dialog'
import { notifySuccess } from '../ui/haptics'
import { ListItem } from '../ui/ListItem'
import { Text } from '../ui/Text'
import { TextField } from '../ui/TextField'
import { space } from '../ui/tokens'
import { useClient } from './ClientContext'
import {
  canLaunch,
  defaultFolder,
  folderName,
  NO_TEMPLATE,
  toRequest,
  visibleTemplates,
  type FolderChoice,
  type TemplateChoice
} from './launchForm'
import { launchSession, loadRecentFolders, loadTemplates } from './remoteData'
import { useAction } from './useAction'
import { shownWorkspace, useWorkspaceStore } from './workspaceStore'

export interface LaunchSheetProps {
  visible: boolean
  onClose: () => void
  /** The new session's terminal: the phone opens it. */
  onLaunched: (terminalId: string) => void
}

export function LaunchSheet({ visible, onClose, onLaunched }: LaunchSheetProps): React.JSX.Element {
  const client = useClient()
  const launch = useAction()
  const workspaceId = useWorkspaceStore((s) => shownWorkspace(s.workspaces, s.picked)?.id)
  const [templates, setTemplates] = useState<ApiTemplate[]>([])
  const [recent, setRecent] = useState<string[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [template, setTemplate] = useState<TemplateChoice | null>(null)
  const [name, setName] = useState('')
  const [folder, setFolder] = useState<FolderChoice | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [typing, setTyping] = useState(false)
  const [args, setArgs] = useState<string[]>([])

  useEffect(() => {
    if (!visible) return
    let live = true
    void Promise.all([loadTemplates(client), loadRecentFolders(client)])
      .then(([found, folders]) => {
        if (!live) return
        const offered = visibleTemplates(found, workspaceId)
        setTemplates(offered)
        setRecent(folders)
        // With no template to offer, `No template` is picked: a folder launch is always possible.
        const first = offered[0] ?? null
        setTemplate(first ?? NO_TEMPLATE)
        setFolder(first === null ? null : defaultFolder(first, folders))
        setArgs(first === null ? [] : first.params.map(() => ''))
      })
      .catch(() => {
        if (live) setLoadFailed(true)
      })
    return () => {
      live = false
    }
  }, [visible, client, workspaceId])

  const close = (): void => {
    setLoadFailed(false)
    onClose()
  }

  const pick = (next: TemplateChoice): void => {
    setTemplate(next)
    // `No template` has no folder of its own: the operator picks one.
    setFolder(next === NO_TEMPLATE ? null : defaultFolder(next, recent))
    setTyping(false)
    setArgs(next === NO_TEMPLATE ? [] : next.params.map(() => ''))
  }

  const pickRecent = (path: string): void => {
    setFolder({ kind: 'recent', path })
    setMenuOpen(false)
    // A folder launch starts with the folder's name, like the desktop's prefill.
    if (template === NO_TEMPLATE && name.trim() === '') setName(folderName(path))
  }

  const form = {
    template,
    name,
    folder,
    args,
    ...(workspaceId !== undefined ? { workspaceId } : {})
  }
  const params = template === null || template === NO_TEMPLATE ? [] : template.params
  const request = toRequest(form)
  const start = (): void => {
    if (request === null) return
    void launch.run(async () => {
      const terminalId = await launchSession(client, request)
      notifySuccess()
      setName('')
      onClose()
      onLaunched(terminalId)
    })
  }

  return (
    <Dialog
      visible={visible}
      variant="sheet"
      title={WORDS.newSession}
      onDismiss={close}
      actions={
        <>
          <Button variant="text" label={WORDS.cancel} onPress={close} />
          <Button
            label={WORDS.launch}
            busy={launch.busy}
            disabled={!canLaunch(form)}
            onPress={start}
          />
        </>
      }
    >
      {loadFailed ? <Banner inset={false} tone="error" lines={[WORDS.loadFailed]} /> : null}
      {launch.failed ? <Banner inset={false} tone="error" lines={[WORDS.launchFailed]} /> : null}
      <>
        <Text variant="titleSmall" tone="onVar">
          {WORDS.template}
        </Text>
        <View
          accessibilityRole="radiogroup"
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}
        >
          <Chip
            label={WORDS.noTemplate}
            selected={template === NO_TEMPLATE}
            onPress={() => pick(NO_TEMPLATE)}
          />
          {templates.map((t) => (
            <Chip
              key={t.id}
              label={t.name}
              selected={template !== NO_TEMPLATE && t.id === template?.id}
              onPress={() => pick(t)}
            />
          ))}
        </View>
        <TextField label={WORDS.sessionName} value={name} onChangeText={setName} />
        {params.map((param, i) => (
          <TextField
            key={param.label}
            label={param.label}
            value={args[i] ?? ''}
            onChangeText={(text) => setArgs((prev) => prev.map((a, j) => (j === i ? text : a)))}
          />
        ))}
        {typing ? (
          <>
            <TextField
              label={WORDS.folder}
              value={folder?.path ?? ''}
              autoFocus
              onChangeText={(path) => setFolder({ kind: 'typed', path })}
            />
            <Button
              variant="text"
              label={WORDS.recentFolders}
              onPress={() => {
                setTyping(false)
                setMenuOpen(true)
              }}
            />
          </>
        ) : (
          <ListItem
            title={WORDS.folder}
            icon={folderPng}
            supporting={folder?.path ?? ''}
            supportingMono
            onPress={() => setMenuOpen((open) => !open)}
            accessibilityLabel={`${WORDS.folder}: ${folder?.path ?? ''}`}
          />
        )}
        {menuOpen && !typing ? (
          <View accessibilityRole="list" accessibilityLabel={WORDS.recentFolders}>
            <Text variant="labelMedium" tone="onVar">
              {WORDS.recentFolders}
            </Text>
            {recent.map((path) => (
              <ListItem key={path} title={path} onPress={() => pickRecent(path)} />
            ))}
            <ListItem
              title={WORDS.typeAPath}
              icon={typePathPng}
              onPress={() => {
                setTyping(true)
                setMenuOpen(false)
              }}
            />
          </View>
        ) : null}
      </>
    </Dialog>
  )
}
