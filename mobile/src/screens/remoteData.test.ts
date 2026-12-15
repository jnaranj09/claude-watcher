import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  BadAnswerError,
  archiveSession,
  deleteSession,
  launchSession,
  loadPastSessions,
  loadRecentFolders,
  loadTemplates,
  loadWorkspaces,
  markSeen,
  newInPlace,
  openPastSession,
  renameSession
} from './remoteData'

const requester = (
  answer: unknown
): { request: Mock<(command: string, input?: object) => Promise<unknown>> } => ({
  request: vi.fn<(command: string, input?: object) => Promise<unknown>>().mockResolvedValue(answer)
})

describe('the read commands', () => {
  it('parse the workspaces, the templates and the recent folders', async () => {
    const workspaces = [{ id: 'w1', name: 'claude-watcher', color: 'indigo', active: true }]
    expect(await loadWorkspaces(requester(workspaces))).toEqual(workspaces)
    expect(await loadRecentFolders(requester({ folders: ['/a', '/b'] }))).toEqual(['/a', '/b'])
    const template = {
      id: 't1',
      name: 'Review',
      cwd: '/p',
      model: null,
      permissionMode: null,
      effort: null,
      workspaceId: null,
      initialPrompt: null,
      params: [],
      promptBroken: false,
      promptVersion: '0123456789abcdef'
    }
    expect(await loadTemplates(requester([template]))).toEqual([template])
  })

  it('reject an answer that is not the shape main validated, naming only the command', async () => {
    const error = await loadRecentFolders(
      requester({ folders: 'x', secret: 'terminal bytes' })
    ).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BadAnswerError)
    expect((error as Error).message).toBe('bad_answer folders.recent')
  })
})

describe('the write commands', () => {
  it('launch sends the template, name, folder and prompt as the body, and returns the terminal id', async () => {
    const client = requester({ terminalId: 'term-9' })
    const id = await launchSession(client, {
      templateId: 't1',
      name: 'fix',
      folder: { recent: '/a' },
      prompt: { kind: 'skip' }
    })
    expect(id).toBe('term-9')
    expect(client.request).toHaveBeenCalledWith('sessions.launch', {
      body: { templateId: 't1', name: 'fix', folder: { recent: '/a' }, prompt: { kind: 'skip' } }
    })
  })

  it('launch fails on an answer with no terminal id', async () => {
    await expect(
      launchSession(requester({}), {
        templateId: 't',
        name: 'n',
        folder: { typed: '/x' },
        prompt: { kind: 'skip' }
      })
    ).rejects.toBeInstanceOf(BadAnswerError)
  })

  it('newInPlace, archive, delete, rename and seen send their bodies', async () => {
    const client = requester({ terminalId: 't1' })
    expect(await newInPlace(client, 't1')).toBe('t1')
    await archiveSession(client, 't1')
    await deleteSession(client, 't1', 's1')
    await renameSession(client, 's1', 'new name')
    await markSeen(client, 's1')
    expect(client.request.mock.calls).toEqual([
      ['sessions.newInPlace', { body: { terminalId: 't1' } }],
      ['sessions.archive', { body: { terminalId: 't1' } }],
      ['sessions.delete', { body: { terminalId: 't1', sessionId: 's1' } }],
      ['sessions.rename', { body: { id: 's1', name: 'new name' } }],
      ['sessions.seen', { body: { id: 's1' } }]
    ])
  })
})

describe('the past sessions commands', () => {
  const row = {
    id: 'p1',
    name: 'Fix',
    cwd: '/p',
    endedAt: 1700000000000,
    tagIds: [],
    launchedAt: 1699990000000
  }

  it('loadPastSessions sends past.list with the workspace and returns the rows', async () => {
    const client = requester({ sessions: [row] })
    expect(await loadPastSessions(client, 'w1')).toEqual([row])
    expect(client.request).toHaveBeenCalledWith('past.list', { body: { workspaceId: 'w1' } })
  })

  it('a past.list answer with an extra key is a BadAnswerError', async () => {
    const client = requester({ sessions: [{ ...row, tags: [] }] })
    await expect(loadPastSessions(client, 'w1')).rejects.toBeInstanceOf(BadAnswerError)
  })

  it('openPastSession returns the terminal id', async () => {
    const client = requester({ terminalId: 't9' })
    expect(await openPastSession(client, 'p1')).toBe('t9')
    expect(client.request).toHaveBeenCalledWith('past.open', { body: { id: 'p1' } })
  })

  it('a past.open answer with an empty terminal id is a BadAnswerError', async () => {
    const client = requester({ terminalId: '' })
    await expect(openPastSession(client, 'p1')).rejects.toBeInstanceOf(BadAnswerError)
  })
})
