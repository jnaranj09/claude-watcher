// The phone's Past sessions screen (spec 2026-12-01-phone-past-sessions "Phone"): the ended sessions
// of the workspace the phone shows, searchable by name; a tap opens one on the desktop and goes to
// its terminal. Every refusal is one line; while the desktop does not answer, no rows.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { WORDS } from '../copy'
import { panOf } from '../ui/testing/gestureHandlerStub'
import { finishAnimations } from '../ui/testing/reanimatedStub'
import { BackHandler } from '../ui/testing/reactNativeStub'
import { motion } from '../ui/tokens'
import { useBoardStore } from './boardStore'
import { ClientProvider } from './ClientContext'
import { useNavStore } from './navStore'
import { PastSessionsScreen } from './PastSessionsScreen'
import { useWorkspaceStore } from './workspaceStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HOUR = 3_600_000

const past = (id: string, name: string, endedAgo: number): RemotePastSession => ({
  id,
  name,
  cwd: `/home/me/${name}`,
  endedAt: Date.now() - endedAgo,
  tagIds: [],
  launchedAt: Date.now() - endedAgo - HOUR
})

const live = (id: string, terminalId: string): RemoteSession => ({
  id,
  sessionName: id,
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId
})

type Handler = (body: Record<string, unknown>) => Promise<unknown>

interface Rig {
  tree: ReactTestRenderer
  request: ReturnType<typeof vi.fn>
}

/** The `SessionListScreen` rig: a fake client whose `request` is routed by command name. */
async function render(handlers: Record<string, Handler>): Promise<Rig> {
  const request = vi.fn((command: string, input?: { body?: Record<string, unknown> }) => {
    const handler = handlers[command]
    return handler === undefined ? Promise.resolve([]) : handler(input?.body ?? {})
  })
  const client = { request, retry: vi.fn() } as unknown as Client
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={client}>
        <PastSessionsScreen />
      </ClientProvider>
    )
  })
  return { tree: tree as ReactTestRenderer, request }
}

const listed =
  (...sessions: RemotePastSession[]): Handler =>
  () =>
    Promise.resolve({ sessions })

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

/** A row: a Pressable whose TalkBack hint is `Open`. */
const isRow = (n: ReactTestInstance): boolean =>
  String(n.type) === 'Pressable' && n.props.accessibilityHint === WORDS.open

/** A row's name: its first line of text. */
const rowName = (n: ReactTestInstance): string =>
  [n.findAll((t) => String(t.type) === 'Text')[0]?.props.children].flat().join('')

/** The past-session rows, as `<name>, <hint>`. */
const rows = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll(isRow).map((n) => `${rowName(n)}, ${String(n.props.accessibilityHint)}`)

const row = (
  tree: ReactTestRenderer,
  name: string
): ReturnType<ReactTestRenderer['root']['find']> =>
  tree.root.find((n) => isRow(n) && rowName(n) === name)

const tap = async (tree: ReactTestRenderer, name: string): Promise<void> => {
  await act(async () => {
    row(tree, name).props.onPress()
  })
}

const calls = (request: ReturnType<typeof vi.fn>, command: string): unknown[][] =>
  request.mock.calls.filter((c) => c[0] === command)

describe('PastSessionsScreen', () => {
  afterEach(() => vi.useRealTimers())

  beforeEach(() => {
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
    useWorkspaceStore.setState({
      workspaces: [
        { id: 'w', name: 'Personal', color: 'slate', active: true },
        { id: 'w2', name: 'Ops', color: 'slate', active: false }
      ],
      picked: null
    })
    useBoardStore.getState().applySnapshot([])
    useNavStore.setState({ route: { name: 'past' } })
  })

  it("loads the shown workspace's past sessions in main's order (the screen does not sort)", async () => {
    const { tree, request } = await render({
      'past.list': listed(past('b', 'beta', 3 * HOUR), past('a', 'alpha', HOUR))
    })
    expect(calls(request, 'past.list')).toEqual([['past.list', { body: { workspaceId: 'w' } }]])
    expect(rows(tree)).toEqual([`beta, ${WORDS.open}`, `alpha, ${WORDS.open}`])
    expect(texts(tree)).toContain('alpha · 1 h ago')
    expect(texts(tree)).toContain(WORDS.pastSessions)
  })

  it('TalkBack reads a row as name, folder and age, with Open as the hint', async () => {
    const { tree } = await render({ 'past.list': listed(past('a', 'alpha', HOUR)) })
    expect(row(tree, 'alpha').props.accessibilityLabel).toBe('alpha, alpha · 1 h ago')
    expect(row(tree, 'alpha').props.accessibilityHint).toBe(WORDS.open)
  })

  it('search filters by name, and a search with no match says so', async () => {
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR), past('b', 'beta', 3 * HOUR))
    })
    const search = tree.root.find(
      (n) => String(n.type) === 'TextInput' && n.props.accessibilityLabel === WORDS.search
    )
    await act(async () => {
      search.props.onChangeText('  BET ')
    })
    expect(rows(tree)).toEqual([`beta, ${WORDS.open}`])
    await act(async () => {
      search.props.onChangeText('zzz')
    })
    expect(rows(tree)).toEqual([])
    expect(texts(tree)).toContain('No past sessions match your search or filters.')
  })

  it('an empty workspace says No past sessions in this workspace.', async () => {
    const { tree } = await render({ 'past.list': listed() })
    expect(texts(tree)).toContain('No past sessions in this workspace.')
  })

  it('a load failure shows the line and Try again reloads', async () => {
    let fail = true
    const { tree, request } = await render({
      'past.list': () =>
        fail
          ? Promise.reject(new RpcError('internal', 500))
          : Promise.resolve({ sessions: [past('a', 'alpha', HOUR)] })
    })
    expect(texts(tree)).toContain('Could not load past sessions')
    expect(rows(tree)).toEqual([])
    fail = false
    const tryAgain = tree.root.find(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.tryAgain
    )
    await act(async () => {
      tryAgain.props.onPress()
    })
    expect(calls(request, 'past.list')).toHaveLength(2)
    expect(texts(tree)).not.toContain('Could not load past sessions')
    expect(rows(tree)).toEqual([`alpha, ${WORDS.open}`])
  })

  it('tapping a row opens it and goes to its terminal', async () => {
    const { tree, request } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () => Promise.resolve({ terminalId: 'term-9' })
    })
    await tap(tree, 'alpha')
    expect(calls(request, 'past.open')).toEqual([['past.open', { body: { id: 'a' } }]])
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 'term-9' })
  })

  it("already_open goes to the live card's terminal", async () => {
    useBoardStore.getState().applySnapshot([live('a', 'term-live')])
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () => Promise.reject(new RpcError('already_open', 409))
    })
    await tap(tree, 'alpha')
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 'term-live' })
    expect(texts(tree)).not.toContain('That session is already open')
  })

  it('already_open with no live card on the board shows the line', async () => {
    useBoardStore.getState().applySnapshot([live('other', 'term-other')])
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () => Promise.reject(new RpcError('already_open', 409))
    })
    await tap(tree, 'alpha')
    expect(useNavStore.getState().route).toEqual({ name: 'past' })
    expect(texts(tree)).toContain('That session is already open')
  })

  it('a refusal shows its line and reloads the list', async () => {
    const { tree, request } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () => Promise.reject(new RpcError('transcript_missing', 409))
    })
    await tap(tree, 'alpha')
    expect(texts(tree)).toContain(
      'Claude no longer has this conversation. Forget it on the desktop to remove it from the list'
    )
    expect(calls(request, 'past.list')).toHaveLength(2)
    expect(useNavStore.getState().route).toEqual({ name: 'past' })
  })

  it('rows are not pressable while an Open runs', async () => {
    const { tree, request } = await render({
      'past.list': listed(past('a', 'alpha', HOUR), past('b', 'beta', 2 * HOUR)),
      'past.open': () => new Promise<never>(() => undefined)
    })
    await tap(tree, 'alpha')
    await tap(tree, 'alpha')
    await tap(tree, 'beta')
    expect(calls(request, 'past.open')).toHaveLength(1)
  })

  it('while an Open runs the tapped row is busy and the others are disabled', async () => {
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR), past('b', 'beta', 2 * HOUR)),
      'past.open': () => new Promise<never>(() => undefined)
    })
    await tap(tree, 'alpha')
    expect(row(tree, 'alpha').props.accessibilityState).toMatchObject({ busy: true })
    expect(row(tree, 'beta').props.accessibilityState).toMatchObject({
      busy: false,
      disabled: true
    })
    expect(tree.root.findAll((n) => String(n.type) === 'ActivityIndicator')).toHaveLength(1)
  })

  it('switching the shown workspace clears the refusal line, and switching back keeps it gone', async () => {
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () => Promise.reject(new RpcError('folder_missing', 409))
    })
    await tap(tree, 'alpha')
    expect(texts(tree)).toContain('That folder no longer exists')
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })
    expect(texts(tree)).not.toContain('That folder no longer exists')
    await act(async () => {
      useWorkspaceStore.getState().pick('w')
    })
    expect(rows(tree)).toEqual([`alpha, ${WORDS.open}`])
    expect(texts(tree)).not.toContain('That folder no longer exists')
  })

  it('a refusal that comes back after a workspace switch shows no line', async () => {
    let refuse: (reason: unknown) => void = () => undefined
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () =>
        new Promise((_resolve, reject) => {
          refuse = reject
        })
    })
    await tap(tree, 'alpha')
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })
    await act(async () => {
      refuse(new RpcError('folder_missing', 409))
    })
    expect(texts(tree)).not.toContain('That folder no longer exists')
  })

  it('shows no rows once the connection is lost', async () => {
    const { tree, request } = await render({
      'past.list': listed(past('a', 'alpha', HOUR))
    })
    expect(rows(tree)).toEqual([`alpha, ${WORDS.open}`])
    await act(async () => {
      useConnectionStore.setState({ state: 'noAnswer' })
    })
    expect(rows(tree)).toEqual([])
    expect(calls(request, 'past.list')).toHaveLength(1)
    expect(texts(tree)).toContain("Can't reach the desktop")
  })

  it('an answer for the workspace shown before a switch never shows its rows', async () => {
    let answerW: (value: unknown) => void = () => undefined
    const { tree } = await render({
      'past.list': (body) =>
        body.workspaceId === 'w'
          ? new Promise((resolve) => {
              answerW = resolve
            })
          : Promise.resolve({ sessions: [past('o', 'ops-one', HOUR)] })
    })
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })
    await act(async () => {
      answerW({ sessions: [past('a', 'alpha', HOUR)] })
    })
    expect(rows(tree)).toEqual([`ops-one, ${WORDS.open}`])
  })

  it("while the new workspace's list loads, the old workspace's rows are not shown", async () => {
    const { tree } = await render({
      'past.list': (body) =>
        body.workspaceId === 'w'
          ? Promise.resolve({ sessions: [past('a', 'alpha', HOUR)] })
          : new Promise<never>(() => undefined)
    })
    expect(rows(tree)).toEqual([`alpha, ${WORDS.open}`])
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })
    expect(rows(tree)).toEqual([])
  })

  it('switching the shown workspace reloads with the new id', async () => {
    const { tree, request } = await render({
      'past.list': (body) =>
        Promise.resolve({
          sessions: body.workspaceId === 'w2' ? [past('o', 'ops-one', HOUR)] : []
        })
    })
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })
    expect(calls(request, 'past.list').map((c) => c[1])).toEqual([
      { body: { workspaceId: 'w' } },
      { body: { workspaceId: 'w2' } }
    ])
    expect(rows(tree)).toEqual([`ops-one, ${WORDS.open}`])
  })

  it('back returns to the session list', async () => {
    const { tree } = await render({ 'past.list': listed() })
    const back = tree.root.find(
      (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === WORDS.backToSessions
    )
    await act(async () => {
      back.props.onPress()
    })
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
  })

  /** The list's pull (`PullScroll`): `onRefresh` drags past `pullArm` and releases through the
   *  gesture stub; `refreshing` is the indicator saying Refreshing, once its spring has settled. */
  const refresh = (tree: ReactTestRenderer): { refreshing: boolean; onRefresh: () => void } => ({
    get refreshing(): boolean {
      act(() => {
        finishAnimations()
      })
      return texts(tree).includes('Refreshing')
    },
    onRefresh: () => {
      const pan = panOf(tree)
      pan.drag(80)
      pan.release()
    }
  })

  const searchFields = (tree: ReactTestRenderer): unknown[] =>
    tree.root.findAll(
      (n) => String(n.type) === 'TextInput' && n.props.accessibilityLabel === WORDS.search
    )

  it('pull-to-refresh reloads the list', async () => {
    let answer = [past('a', 'alpha', HOUR)]
    const { tree, request } = await render({
      'past.list': () => Promise.resolve({ sessions: answer })
    })
    answer = [past('b', 'beta', HOUR), past('a', 'alpha', HOUR)]
    await act(async () => {
      refresh(tree).onRefresh()
    })
    expect(calls(request, 'past.list')).toHaveLength(2)
    expect(rows(tree)).toEqual([`beta, ${WORDS.open}`, `alpha, ${WORDS.open}`])
  })

  it('the pull indicator stops once the reload answers', async () => {
    vi.useFakeTimers()
    let answer: (value: unknown) => void = () => undefined
    let first = true
    const { tree } = await render({
      'past.list': () => {
        if (first) {
          first = false
          return Promise.resolve({ sessions: [past('a', 'alpha', HOUR)] })
        }
        return new Promise((resolve) => {
          answer = resolve
        })
      }
    })
    await act(async () => {
      refresh(tree).onRefresh()
    })
    expect(refresh(tree).refreshing).toBe(true)
    await act(async () => {
      answer({ sessions: [past('a', 'alpha', HOUR)] })
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(motion.refreshMin)
    })
    expect(refresh(tree).refreshing).toBe(false)
  })

  it('the first load shows progress until past.list answers', async () => {
    let answer: (value: unknown) => void = () => undefined
    const { tree } = await render({
      'past.list': () =>
        new Promise((resolve) => {
          answer = resolve
        })
    })
    expect(refresh(tree).refreshing).toBe(true)
    await act(async () => {
      answer({ sessions: [past('a', 'alpha', HOUR)] })
    })
    expect(refresh(tree).refreshing).toBe(false)
  })

  it('a search that matches nothing keeps the Search field, so the query can be cleared', async () => {
    const { tree } = await render({ 'past.list': listed(past('a', 'alpha', HOUR)) })
    const searchFields = (): ReactTestInstance[] =>
      tree.root.findAll(
        (n) => String(n.type) === 'TextInput' && n.props.accessibilityLabel === WORDS.search
      )
    await act(async () => {
      searchFields()[0]?.props.onChangeText('zzz')
    })
    expect(rows(tree)).toEqual([])
    expect(searchFields()).toHaveLength(1)
  })

  it('Android back returns to the session list', async () => {
    BackHandler.reset()
    await render({ 'past.list': listed() })
    let handled = false
    await act(async () => {
      handled = BackHandler.press()
    })
    expect(handled).toBe(true)
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
  })

  it("a second tap clears the first tap's refusal line while its Open runs", async () => {
    let refused = false
    const { tree } = await render({
      'past.list': listed(past('a', 'alpha', HOUR)),
      'past.open': () => {
        if (refused) return new Promise<never>(() => undefined)
        refused = true
        return Promise.reject(new RpcError('folder_missing', 409))
      }
    })
    await tap(tree, 'alpha')
    expect(texts(tree)).toContain('That folder no longer exists')
    await tap(tree, 'alpha')
    expect(texts(tree)).not.toContain('That folder no longer exists')
  })

  it('the top bar names the workspace it lists', async () => {
    const { tree } = await render({ 'past.list': listed() })
    expect(texts(tree)).toContain('Personal')
    await act(async () => {
      useWorkspaceStore.getState().pick('w2')
    })
    expect(texts(tree)).toContain('Ops')
    expect(texts(tree)).not.toContain('Personal')
  })

  it('a workspace with no past sessions shows no Search field', async () => {
    const { tree } = await render({ 'past.list': listed() })
    expect(texts(tree)).toContain('No past sessions in this workspace.')
    expect(searchFields(tree)).toHaveLength(0)
  })
})
