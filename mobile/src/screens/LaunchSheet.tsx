// Launch, "C: sheet over the list" (owner pick): template chips (the shown workspace's own and the
// global ones, plus `No template`: a plain claude in a folder, like the desktop's folder pick), the
// session name, and a Folder that is a dropdown of `folders.recent` or a typed path. The session
// lands in the shown workspace. Launch opens the new session's terminal.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { PROMPT_TERMS } from '@shared/copy/promptTerms'
import type { ApiTemplate } from '@shared/schemas/api'
import { RpcError } from '../connection/rpc'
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
import { useColors } from '../ui/theme'
import { shape, space } from '../ui/tokens'
import { useClient } from './ClientContext'
import {
  askedParams,
  canLaunch,
  canSkip,
  defaultFolder,
  folderName,
  keptArgs,
  launchProblem,
  NO_TEMPLATE,
  promptState,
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
  const c = useColors()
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
  // The reason line shows once a value field was edited (the desktop's rule).
  const [edited, setEdited] = useState(false)
  const [promptChanged, setPromptChanged] = useState(false)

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
        setArgs(askedParams(first).map(() => ''))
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
    setPromptChanged(false)
    onClose()
  }

  const pick = (next: TemplateChoice): void => {
    setTemplate(next)
    // `No template` has no folder of its own: the operator picks one.
    setFolder(next === NO_TEMPLATE ? null : defaultFolder(next, recent))
    setTyping(false)
    setArgs(next === NO_TEMPLATE ? [] : askedParams(next).map(() => ''))
    setEdited(false)
    setPromptChanged(false)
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
  const state = promptState(template)
  const params = askedParams(template)
  const problem = launchProblem(form)
  const real = template !== null && template !== NO_TEMPLATE ? template : null

  // The desktop changed the template's prompt under the sheet: list again, keep the values whose
  // `$n label` is unchanged, stay open.
  const reload = async (): Promise<void> => {
    const found = visibleTemplates(await loadTemplates(client), workspaceId)
    setTemplates(found)
    if (real === null) return
    const fresh = found.find((t) => t.id === real.id)
    if (fresh === undefined) {
      // Never fall back to `No template`: the next Launch would start a plain claude, not what the
      // operator picked. No choice greys Launch and Skip prompt until they pick one. The name and
      // folder stay as they are.
      setTemplate(null)
      setArgs([])
      return
    }
    setTemplate(fresh)
    setArgs(keptArgs(askedParams(real), args, askedParams(fresh)))
  }

  const start = (action: 'run' | 'skip'): void => {
    const request = toRequest(form, action)
    if (request === null) return
    setPromptChanged(false)
    void launch.run(async () => {
      try {
        const terminalId = await launchSession(client, request)
        notifySuccess()
        setName('')
        onClose()
        onLaunched(terminalId)
      } catch (err) {
        if (err instanceof RpcError && err.code === 'prompt_changed') {
          setPromptChanged(true)
          await reload().catch(() => setLoadFailed(true))
          return
        }
        throw err
      }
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
          {state === 'none' ? null : (
            <Button
              variant={state === 'broken' ? 'filled' : 'outlined'}
              label={PROMPT_TERMS.skipPrompt}
              busy={launch.busy}
              disabled={!canSkip(form)}
              onPress={() => start('skip')}
            />
          )}
          {state === 'broken' ? null : (
            <Button
              label={WORDS.launch}
              busy={launch.busy}
              disabled={!canLaunch(form)}
              onPress={() => start(state === 'ready' ? 'run' : 'skip')}
            />
          )}
        </>
      }
    >
      {loadFailed ? <Banner inset={false} tone="error" lines={[WORDS.loadFailed]} /> : null}
      {promptChanged ? (
        <Banner inset={false} tone="error" lines={[PROMPT_TERMS.promptChanged]} />
      ) : null}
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
        {real !== null && state !== 'none' ? (
          <>
            <Text variant="titleSmall" tone="onVar">
              {PROMPT_TERMS.initialPrompt}
            </Text>
            <View style={{ padding: space.lg, borderRadius: shape.md, backgroundColor: c.surfHi }}>
              <Text variant="bodyMedium" tone="onVar">
                {state === 'broken' ? PROMPT_TERMS.brokenPhone : real.initialPrompt}
              </Text>
            </View>
          </>
        ) : null}
        {params.map((param, i) => (
          <TextField
            key={`${i}-${param.label}`}
            label={`$${i + 1} ${param.label}`}
            value={args[i] ?? ''}
            onChangeText={(text) => {
              setEdited(true)
              setArgs((prev) => prev.map((a, j) => (j === i ? text : a)))
            }}
          />
        ))}
        {edited && problem !== null ? (
          <Text variant="bodySmall" tone="onVar">
            {problem}
          </Text>
        ) : null}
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
