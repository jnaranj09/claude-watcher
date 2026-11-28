// The share screen, mockup E: titled `Send to which session?`, a card per shared file, the sessions
// grouped under the session list's headings; `Upload to <session>` shows once one is picked and
// opens that terminal with the files in its compose box. Disconnected: the notice and no list. The
// ✕ drops the share.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { Client } from '../connection/client'
import type { SharedFile } from '../connection/filesNative'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { composeFor, useComposeStore } from './composeModel'
import { useNavStore } from './navStore'
import { ShareScreen } from './ShareScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../connection/files', () => ({
  uploadFile: () => Promise.resolve({ ok: true, path: '/up/a.pdf' })
}))

const card = (id: string, over: Partial<RemoteSession> = {}): RemoteSession => ({
  id,
  sessionName: id,
  projectPath: '/p',
  status: 'Idle',
  column: 'idle',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: `t-${id}`,
  ...over
})

const files: SharedFile[] = [
  { uri: 'file:///cache/shared/1-a.pdf', name: 'a.pdf', size: 840 * 1024, mime: null }
]

async function render(): Promise<ReactTestRenderer> {
  const client = { request: vi.fn(() => Promise.resolve([])) } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <ShareScreen files={files} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const pressable = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)

beforeEach(() => {
  useBoardStore.getState().clear()
  useComposeStore.setState({ boxes: {} })
  useNavStore.setState({ route: { name: 'share', files } })
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useBoardStore
    .getState()
    .applySnapshot([
      card('release-build', { column: 'needs-you', status: 'NeedsPermission' }),
      card('expenses-bot')
    ])
})

describe('ShareScreen', () => {
  it('asks Send to which session? with the file card and the grouped sessions', async () => {
    const tree = await render()
    const t = texts(tree)
    expect(t).toContain('Send to which session?')
    expect(t).toContain('a.pdf')
    expect(t).toContain('840 KB')
    expect(t.indexOf('Needs you')).toBeLessThan(t.indexOf('Idle'))
    expect(t).toContain('release-build')
    expect(t.some((x) => x.startsWith('Upload to'))).toBe(false)
  })

  it('Upload to <session> fills that terminal`s compose box and opens it', async () => {
    const tree = await render()
    await act(async () => pressable(tree, 'expenses-bot, Idle')[0]?.props.onPress())
    expect(texts(tree)).toContain('Upload to expenses-bot')
    await act(async () => pressable(tree, 'Upload to expenses-bot')[0]?.props.onPress())
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 't-expenses-bot' })
    expect(composeFor('t-expenses-bot').items.map((i) => i.name)).toEqual(['a.pdf'])
  })

  it('disconnected: the connection notice, no list', async () => {
    useConnectionStore.setState({ state: 'noAnswer' })
    const tree = await render()
    const t = texts(tree)
    expect(t).toContain('Sessions show here when the desktop answers.')
    expect(t).not.toContain('release-build')
    expect(tree.root.findAll((n) => n.props.testID === 'connection-notice').length).toBeGreaterThan(
      0
    )
  })

  it('the ✕ drops the share and returns to the list', async () => {
    const tree = await render()
    await act(async () => pressable(tree, 'Cancel')[0]?.props.onPress())
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
  })
})
