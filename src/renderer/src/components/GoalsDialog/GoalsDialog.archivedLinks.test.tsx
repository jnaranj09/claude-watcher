// Goals — a task row's archived sessions: a session linked to the task that is no longer on the
// board still shows, by its Past sessions record, as `<name> · Past`, and a click reopens it
// (`openOrFocusPast`, the Past sessions page's Open). The real goalsStore, pastSessionsStore and
// boardStore run; only the IPC bridges are faked.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GoalsDialog } from './GoalsDialog'
import { goalsStore } from '../../stores/goalsStore'
import { pastSessionsStore } from '../../stores/pastSessionsStore'
import { workspacesStore } from '../../stores/workspacesStore'
import { boardStore, type BoardSession } from '../../stores/boardStore'
import type { Goal, PastSession, Task, Workspace } from '../../../../shared/ipc/contract'
import { dialogToast } from '../../test/toasts'

const WS: Workspace[] = [{ id: 'w1', name: 'Ops', color: 'blue', defaultCwd: null }]

const task = (over: Partial<Task> = {}): Task => ({
  id: 't1',
  workspaceId: 'w1',
  goalId: null,
  title: 'Write the spec',
  status: 'open',
  sessionIds: [],
  createdAt: 1,
  doneAt: null,
  doneBy: null,
  check: null,
  leftWith: null,
  lastSeenAt: null,
  report: null,
  originSessionId: null,
  folder: null,
  touchedBy: [],
  ...over
})
const goal: Goal = {
  id: 'g1',
  workspaceId: 'w1',
  name: 'Fix login',
  defaultCwd: '/repo',
  saveToFile: false,
  createdAt: 1,
  memorySessionIds: []
}
const record = (id: string, name: string): PastSession => ({
  id,
  name,
  cwd: '/repo',
  workspaceId: 'w1',
  tagIds: [],
  launchedAt: 1,
  endedAt: 2
})
const live = (id: string, sessionName: string): BoardSession => ({
  id,
  sessionName,
  projectPath: '/repo',
  status: 'x',
  pid: 1,
  column: 'working',
  enteredColumnAt: 1,
  workspaceId: 'w1',
  tagIds: []
})
const wrapped = (code: string): Error =>
  new Error(`Error invoking remote method 'past-sessions:open': Error: ${code}`)

let list: ReturnType<typeof vi.fn>
let openPast: ReturnType<typeof vi.fn>
let unmount: (() => void) | undefined

beforeEach(() => {
  list = vi.fn(() => Promise.resolve([] as PastSession[]))
  openPast = vi.fn(() => Promise.resolve({ terminalId: 'term-9', workspaceId: 'w1', name: 'x' }))
  ;(window as unknown as { pastSessions: unknown }).pastSessions = { list, open: openPast }
  ;(window as unknown as { workspaces: unknown }).workspaces = {
    setActive: vi.fn(() => Promise.resolve({ activeId: 'w1', workspaces: WS }))
  }
  ;(window as unknown as { goals: unknown }).goals = { onChanged: vi.fn(() => () => {}) }
  act(() => {
    workspacesStore.setState({ workspaces: WS, activeId: 'w1', loaded: true })
    pastSessionsStore.setState({ sessions: [], loaded: false })
    boardStore.setState({ viewMode: 'board', focusedTerminalId: null, launchedTerminals: {} })
    boardStore.setState({ sessionsById: {}, terminalIdBySessionId: {}, selectedId: null })
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  act(() => {
    goalsStore.setState({
      goals: [],
      tasks: [],
      fileProblems: [],
      loaded: false,
      loadFailed: false
    })
    pastSessionsStore.setState({ sessions: [], loaded: false })
    workspacesStore.setState({ workspaces: [], activeId: 'default', loaded: false })
    boardStore.setState({ sessionsById: {}, terminalIdBySessionId: {}, selectedId: null })
  })
  vi.restoreAllMocks()
})

/** Open the sheet on its Daily tasks pane, with these tasks. */
function openDaily(tasks: Task[], onClose: () => void = () => {}): void {
  act(() =>
    goalsStore.setState({ goals: [goal], tasks, fileProblems: [], loaded: true, loadFailed: false })
  )
  unmount = render(<GoalsDialog onClose={onClose} />).unmount
}

describe('GoalsDialog task row: archived sessions', () => {
  it('shows a linked session that ended as `<name> · Past`, from its Past sessions record', async () => {
    list.mockResolvedValue([record('s1', 'Fix login')])
    openDaily([task({ sessionIds: ['s1'] })])
    const entry = await screen.findByTestId('task-session-past-s1')
    expect(entry).toHaveTextContent('Fix login · Past')
    expect(entry).toHaveAttribute('title', 'Open Fix login')
    expect(within(screen.getByTestId('task-sessions-t1')).getAllByRole('button')).toHaveLength(1)
  })

  it('live sessions first, then archived ones, each in link order', async () => {
    list.mockResolvedValue([record('a', 'Alpha'), record('b', 'Bravo')])
    act(() => boardStore.setState({ sessionsById: { l: live('l', 'build-api') } }))
    openDaily([task({ sessionIds: ['b', 'l', 'a'] })])
    await screen.findByTestId('task-session-past-a')
    const ids = within(screen.getByTestId('task-sessions-t1'))
      .getAllByRole('button')
      .map((b) => b.getAttribute('data-testid'))
    expect(ids).toEqual(['task-session-open-l', 'task-session-past-b', 'task-session-past-a'])
  })

  it('a session that ends while the sheet is open turns into its Past entry', async () => {
    act(() => boardStore.setState({ sessionsById: { s1: live('s1', 'Fix login') } }))
    openDaily([task({ sessionIds: ['s1'] })])
    expect(list).not.toHaveBeenCalled()
    list.mockResolvedValue([record('s1', 'Fix login')])
    act(() => boardStore.setState({ sessionsById: {} }))
    expect(await screen.findByTestId('task-session-past-s1')).toHaveTextContent('Fix login · Past')
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('loads a fresh copy even when Past sessions were loaded before the session ended', async () => {
    // Opened Past sessions earlier: the store is loaded, without s1. Nothing pushes exits.
    act(() => {
      pastSessionsStore.setState({ sessions: [], loaded: true })
      boardStore.setState({ sessionsById: { s1: live('s1', 'Fix login') } })
    })
    openDaily([task({ sessionIds: ['s1'] })])
    list.mockResolvedValue([record('s1', 'Fix login')])
    act(() => boardStore.setState({ sessionsById: {} }))
    expect(await screen.findByTestId('task-session-past-s1')).toHaveTextContent('Fix login · Past')
  })

  it('a link with no record (forgotten) shows nothing', async () => {
    openDaily([task({ sessionIds: ['gone'] })])
    // Absent only once the records are in: before that, nothing could be drawn anyway.
    await vi.waitFor(() => expect(pastSessionsStore.getState().loaded).toBe(true))
    expect(screen.queryByTestId('task-sessions-t1')).not.toBeInTheDocument()
  })

  it('a click reopens it and closes the sheet', async () => {
    list.mockResolvedValue([record('s1', 'Fix login')])
    const onClose = vi.fn()
    openDaily([task({ sessionIds: ['s1'] })], onClose)
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('task-session-past-s1'))
    expect(openPast).toHaveBeenCalledWith('s1')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(boardStore.getState().focusedTerminalId).toBe('term-9')
  })

  it('already_open goes to the live card and closes the sheet', async () => {
    list.mockResolvedValue([record('s1', 'Fix login')])
    openPast.mockImplementation(() => {
      act(() =>
        boardStore.setState({
          sessionsById: { s1: live('s1', 'Fix login') },
          terminalIdBySessionId: { s1: 'term-1' }
        })
      )
      return Promise.reject(wrapped('already_open'))
    })
    const onClose = vi.fn()
    openDaily([task({ sessionIds: ['s1'] })], onClose)
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('task-session-past-s1'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(boardStore.getState().focusedTerminalId).toBe('term-1')
    expect(dialogToast('goals')).toBeUndefined()
  })

  it('any other refusal is the result toast, in the Past sessions wording', async () => {
    list.mockResolvedValue([record('s1', 'Fix login')])
    openPast.mockRejectedValue(wrapped('folder_missing'))
    const onClose = vi.fn()
    openDaily([task({ sessionIds: ['s1'] })], onClose)
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('task-session-past-s1'))
    expect(dialogToast('goals')).toMatchObject({
      kind: 'error',
      title: 'That folder no longer exists'
    })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a failed load says so under the tasks', async () => {
    list.mockRejectedValue(new Error('boom'))
    openDaily([task({ sessionIds: ['s1'] })])
    expect(await screen.findByTestId('task-sessions-load-failed')).toHaveTextContent(
      'Could not load past sessions'
    )
  })

  it('the Callout goes once no link needs the records (the session is live again)', async () => {
    list.mockRejectedValue(new Error('boom'))
    openDaily([task({ sessionIds: ['s1'] })])
    await screen.findByTestId('task-sessions-load-failed')
    act(() => boardStore.setState({ sessionsById: { s1: live('s1', 'Fix login') } }))
    expect(screen.queryByTestId('task-sessions-load-failed')).not.toBeInTheDocument()
  })

  it('no link that is not live, no load', () => {
    act(() => boardStore.setState({ sessionsById: { s1: live('s1', 'Fix login') } }))
    openDaily([task({ sessionIds: ['s1'] }), task({ id: 't2' })])
    expect(list).not.toHaveBeenCalled()
  })

  it("a goal's task rows show their archived sessions too", async () => {
    list.mockResolvedValue([record('s1', 'Fix login')])
    openDaily([task({ goalId: 'g1', sessionIds: ['s1'] })])
    const user = userEvent.setup()
    await user.click(screen.getByTestId('goal-select-g1'))
    expect(await screen.findByTestId('task-session-past-s1')).toHaveTextContent('Fix login · Past')
  })
})
