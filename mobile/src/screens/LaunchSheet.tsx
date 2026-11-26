// Launch, "C: sheet over the list" (owner pick): template chips, the session name, and a Folder
// that is a dropdown of `folders.recent` or a typed path. Launch opens the new session's terminal.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { ApiTemplate } from '@shared/schemas/api'
import { WORDS } from '../copy'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Dialog } from '../ui/Dialog'
import { EmptyState } from '../ui/EmptyState'
import { ListItem } from '../ui/ListItem'
import { Text } from '../ui/Text'
import { TextField } from '../ui/TextField'
import { space } from '../ui/tokens'
import { useClient } from './ClientContext'
import { canLaunch, defaultFolder, toRequest, type FolderChoice } from './launchForm'
import { launchSession, loadRecentFolders, loadTemplates } from './remoteData'
import { useAction } from './useAction'

export interface LaunchSheetProps {
  visible: boolean
  onClose: () => void
  /** The new session's terminal: the phone opens it. */
  onLaunched: (terminalId: string) => void
}

export function LaunchSheet({ visible, onClose, onLaunched }: LaunchSheetProps): React.JSX.Element {
  const client = useClient()
  const launch = useAction()
  const [templates, setTemplates] = useState<ApiTemplate[]>([])
  const [recent, setRecent] = useState<string[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [template, setTemplate] = useState<ApiTemplate | null>(null)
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
        setTemplates(found)
        setLoaded(true)
        setRecent(folders)
        const first = found[0] ?? null
        setTemplate(first)
        setFolder(first === null ? null : defaultFolder(first, folders))
        setArgs(first === null ? [] : first.params.map(() => ''))
      })
      .catch(() => {
        if (live) setLoadFailed(true)
      })
    return () => {
      live = false
    }
  }, [visible, client])

  const noTemplates = loaded && !loadFailed && templates.length === 0

  const close = (): void => {
    setLoadFailed(false)
    onClose()
  }

  const pick = (next: ApiTemplate): void => {
    setTemplate(next)
    setFolder(defaultFolder(next, recent))
    setTyping(false)
    setArgs(next.params.map(() => ''))
  }

  const form = { template, name, folder, args }
  const request = toRequest(form)
  const start = (): void => {
    if (request === null) return
    void launch.run(async () => {
      const terminalId = await launchSession(client, request)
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
          {noTemplates ? null : (
            <Button
              label={WORDS.launch}
              busy={launch.busy}
              disabled={!canLaunch(form)}
              onPress={start}
            />
          )}
        </>
      }
    >
      {loadFailed ? <Banner tone="error" lines={[WORDS.loadFailed]} /> : null}
      {launch.failed ? <Banner tone="error" lines={[WORDS.launchFailed]} /> : null}
      {noTemplates ? (
        <EmptyState icon="idle" text={WORDS.noTemplates} />
      ) : (
        <>
          <Text variant="titleSmall" tone="onVar">
            {WORDS.template}
          </Text>
          <View
            accessibilityRole="radiogroup"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}
          >
            {templates.map((t) => (
              <Chip
                key={t.id}
                label={t.name}
                selected={t.id === template?.id}
                onPress={() => pick(t)}
              />
            ))}
          </View>
          <TextField label={WORDS.sessionName} value={name} onChangeText={setName} />
          {template?.params.map((param, i) => (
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
                <ListItem
                  key={path}
                  title={path}
                  onPress={() => {
                    setFolder({ kind: 'recent', path })
                    setMenuOpen(false)
                  }}
                />
              ))}
              <ListItem
                title={WORDS.typeAPath}
                onPress={() => {
                  setTyping(true)
                  setMenuOpen(false)
                }}
              />
            </View>
          ) : null}
        </>
      )}
    </Dialog>
  )
}
