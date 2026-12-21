// Invariant I23 (phone half) of the phone Chat view (spec 2026-12-16 "Invariants", "Phone" Past
// read, `### States`; G4, D21, D22, R9): the `Read: <name>` button on a Past row opens `pastChat`;
// a `{ kind: 'past' }` page shows that record's items; `transcript_missing` shows the
// `pastTranscriptMissing` line with no `Try again`; other refusals show the Banner + `Try again`;
// `Open` sends `past.open` with the record id.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REMOTE_TERMS } from '@shared/copy/remoteTerms'
import { relativeEnded } from '@shared/pastSessionView'
import type { ChatItem, ChatPage } from '@shared/remote/chat'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { ClientProvider } from '../screens/ClientContext'
import { useNavStore } from '../screens/navStore'
import { PastSessionsScreen } from '../screens/PastSessionsScreen'
import { usePastStore } from '../screens/pastStore'
import { useTagsStore } from '../screens/tagsStore'
import { useWorkspaceStore } from '../screens/workspaceStore'
import { reset as resetReanimated } from '../ui/testing/reanimatedStub'
import { PastChatScreen } from './PastChatScreen'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const ID = '0f170000-0000-4000-8000-0000000000f1'
/** The injected clock (fake `Date` only): 2026-12-17T12:00:00Z; the record ended 3 h before. */
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0)
const ENDED = NOW - 3 * 3_600_000
const row: RemotePastSession = {
  id: ID,
  name: 'alpha',
  cwd: '/home/me/alpha',
  endedAt: ENDED,
  tagIds: [],
  launchedAt: ENDED - 3_600_000
}
const ANSWER: ChatItem = {
  kind: 'answer',
  id: `700:0f170000-0000-4000-8000-0000000000f7`,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: 'from the past' }] }],
  blocksCut: false,
  raw: 'from the past',
  cut: false
}
const PAGE: ChatPage = { sessionId: ID, items: [ANSWER], earlier: null, gap: false }

let request: ReturnType<typeof vi.fn>
const mounted: ReactTestRenderer[] = []

async function mount(element: React.JSX.Element): Promise<ReactTestRenderer> {
  const client = { request, retry: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<ClientProvider value={client as unknown as Client}>{element}</ClientProvider>)
  })
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}
const textIn = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textIn).join('')
const pressables = (tree: ReactTestRenderer, label: string): ReactTestInstance[] =>
  tree.root.findAll(
    (n) =>
      String(n.type) === 'Pressable' &&
      (n.props.accessibilityLabel === label || textIn(n) === label)
  )
async function press(tree: ReactTestRenderer, label: string): Promise<void> {
  const node = pressables(tree, label)[0]
  if (node === undefined) throw new Error(`no ${label}`)
  await act(async () => {
    ;(node.props.onPress as () => void)()
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
  })
}
const chatPages = (): unknown[][] => request.mock.calls.filter((c) => c[0] === 'chat.page')
const screen = (): React.JSX.Element => <PastChatScreen id={ID} title="alpha" endedAt={ENDED} />

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  request = vi.fn((command: string) => {
    if (command === 'past.list') return Promise.resolve({ sessions: [row] })
    if (command === 'chat.page') return Promise.resolve(PAGE)
    if (command === 'past.open') return Promise.resolve({ terminalId: 't9' })
    return Promise.resolve({})
  })
  usePastStore.setState({ changed: 0 })
  useTagsStore.getState().apply([])
  useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  useWorkspaceStore.setState({
    workspaces: [{ id: 'w', name: 'Personal', color: 'slate', active: true }],
    picked: null
  })
  useNavStore.setState({ route: { name: 'past' } })
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
  resetReanimated()
  useTagsStore.getState().clear()
  vi.useRealTimers()
})

describe('I23 (phone half): reading a Past session', () => {
  it('the row’s Read: <name> button opens pastChat with the record id, name and end time', async () => {
    const tree = await mount(<PastSessionsScreen />)
    await press(tree, 'Read: alpha')
    expect(useNavStore.getState().route).toEqual({
      name: 'pastChat',
      id: ID,
      title: 'alpha',
      endedAt: ENDED
    })
  })

  it("a past page shows that record's items, asked for by record id", async () => {
    const tree = await mount(screen())
    expect(chatPages()[0]).toEqual(['chat.page', { body: { target: { kind: 'past', id: ID } } }])
    expect(textIn(tree.root)).toContain('from the past')
    expect(textIn(tree.root)).toContain('alpha')
    expect(relativeEnded(ENDED, NOW)).toBe('3 h ago')
    expect(textIn(tree.root)).toContain(`Past session · ${relativeEnded(ENDED, NOW)}`)
  })

  it('an empty conversation says so', async () => {
    request.mockImplementation((command: string) =>
      Promise.resolve(command === 'chat.page' ? { ...PAGE, items: [] } : {})
    )
    const tree = await mount(screen())
    expect(textIn(tree.root)).toContain('No messages in this conversation.')
  })

  it('transcript_missing shows the pastTranscriptMissing line and no Try again', async () => {
    request.mockImplementation((command: string) =>
      command === 'chat.page'
        ? Promise.reject(new RpcError('transcript_missing', 409))
        : Promise.resolve({})
    )
    const tree = await mount(screen())
    expect(textIn(tree.root)).toContain(REMOTE_TERMS.pastTranscriptMissing)
    expect(pressables(tree, REMOTE_TERMS.tryAgain)).toEqual([])
  })

  it.each([
    ['session_not_found', new RpcError('session_not_found', 404)],
    ['a timeout', new RpcError('rpc_timeout', null)]
  ])('%s shows the Banner and Try again, which pulls again', async (_n, error) => {
    request.mockImplementation((command: string) =>
      command === 'chat.page' ? Promise.reject(error) : Promise.resolve({})
    )
    const tree = await mount(screen())
    expect(textIn(tree.root)).toContain('Could not load the conversation.')
    expect(pressables(tree, REMOTE_TERMS.tryAgain).length).toBeGreaterThan(0)
    const before = chatPages().length
    await press(tree, REMOTE_TERMS.tryAgain)
    expect(chatPages().length).toBe(before + 1)
  })

  it('Open sends past.open with the record id', async () => {
    const tree = await mount(screen())
    await press(tree, 'Open')
    expect(request).toHaveBeenCalledWith('past.open', { body: { id: ID } })
  })
})
