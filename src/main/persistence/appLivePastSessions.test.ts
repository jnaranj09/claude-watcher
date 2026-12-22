// The app's live records carry `canSend` from the launch override (F18 residual R-3): after a
// crash, Resume of a launch that could send gets `send_to_session` back. Real launch service and
// the real live-record writer through the app's factory; the store is a fake.
import { describe, expect, it } from 'vitest'
import type { PastSession } from '../../shared/schemas/pastSession'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { createLaunchService, type LaunchRequest } from '../pty/launchSession'
import { createLaunchedSet } from '../pty/launchedSet'
import { createAppLivePastSessions } from './appLivePastSessions'

function liveRecordOf(req: LaunchRequest): PastSession | undefined {
  let n = 0
  const service = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: (sessionId) => ({ file: '/bin/true', args: [sessionId] }),
    newTerminalId: () => `live-${++n}`,
    newSessionId: () => `ffffffff-0000-4000-8000-00000000000${++n}`
  })
  const marked: PastSession[] = []
  const live = createAppLivePastSessions({
    store: () => ({ markLive: (r) => marked.push(r), dropLive: () => undefined }),
    now: () => 5_000,
    goalTokens: () => ({ markDoneFor: () => false }),
    launchService: () => service
  })
  const { terminalId } = service.launch(req)
  const id = service.mintSpawn(terminalId)?.sessionId ?? ''
  live.onSession(launchedSession(id))
  return marked.find((r) => r.id === id)
}

describe('the app live records', () => {
  it('a launch that can send writes canSend on its live record', () => {
    expect(liveRecordOf({ cwd: '/work/c', name: 'sender', canSend: true })).toMatchObject({
      canSend: true
    })
  })

  it('a plain launch writes no canSend', () => {
    expect(liveRecordOf({ cwd: '/work/c', name: 'plain' })).not.toHaveProperty('canSend')
  })
})
