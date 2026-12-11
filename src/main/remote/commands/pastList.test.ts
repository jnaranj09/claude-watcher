// `past.list` (spec 2026-12-01 phone past sessions) over the real remote server: the phone lists the
// shown workspace's Past sessions, newest end first, as the strict wire record only.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'
import type { PastSession } from '../../../shared/schemas/pastSession'
import type { Workspace } from '../../../shared/schemas/workspace'

const W1: Workspace = { id: 'w1', name: 'One', color: 'blue', defaultCwd: null }
const W2: Workspace = { id: 'w2', name: 'Two', color: 'green', defaultCwd: null }

const record = (id: string, workspaceId: string, endedAt: number): PastSession => ({
  id,
  name: `session ${id}`,
  cwd: `/work/${id}`,
  workspaceId,
  tagIds: [],
  launchedAt: 1,
  endedAt
})

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

describe('past.list', () => {
  it('lists only the asked workspace, newest end first', async () => {
    const f = makeFakeContext({
      workspaces: [W1, W2],
      pastSessions: [record('a', 'w1', 10), record('b', 'w2', 30), record('c', 'w1', 20)]
    })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.list', { body: { workspaceId: 'w1' } })
    expect(r).toMatchObject({
      ok: true,
      output: {
        sessions: [
          { id: 'c', endedAt: 20 },
          { id: 'a', endedAt: 10 }
        ]
      }
    })
  })

  it('an unknown workspace is workspace_not_found', async () => {
    const f = makeFakeContext({ workspaces: [W1], pastSessions: [record('a', 'w1', 10)] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.list', { body: { workspaceId: 'nope' } })
    expect(r).toMatchObject({ ok: false, status: 404, code: 'workspace_not_found' })
  })

  it('past.list never sends a field outside the wire record', async () => {
    const full: PastSession = {
      ...record('a', 'w1', 10),
      tagIds: ['t1'],
      transcriptPath: '/home/x/.claude/projects/p/a.jsonl',
      memory: {
        state: 'saved',
        specifics: 1,
        facts: 0,
        tasks: 0,
        episodes: 0,
        episodeId: null
      }
    }
    const f = makeFakeContext({ workspaces: [W1], pastSessions: [full] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.list', { body: { workspaceId: 'w1' } })
    // `objectContaining` compares `output` with deep equality: one extra key on a record fails it.
    expect(r).toEqual(
      expect.objectContaining({
        ok: true,
        output: {
          sessions: [
            {
              id: 'a',
              name: 'session a',
              cwd: '/work/a',
              endedAt: 10,
              tagIds: ['t1'],
              launchedAt: 1
            }
          ]
        }
      })
    )
  })

  it('a body with an extra key is invalid_request', async () => {
    const f = makeFakeContext({ workspaces: [W1] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.list', { body: { workspaceId: 'w1', extra: 1 } })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
  })
})
