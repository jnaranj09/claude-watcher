// Scripted sessions (ADR 0005, F18 Task 6): Resume of a Past record puts the record's
// `scripted` / `canSend` on the launch request; an old record (neither key) resumes plain.
import { describe, expect, it } from 'vitest'
import type { PastSession } from '../../shared/schemas/pastSession'
import type { LaunchRequest } from './launchSession'
import { openPastSession } from './pastSessionOpen'

const RECORD: PastSession = {
  id: 'sess-A',
  name: 'n',
  cwd: '/w',
  workspaceId: 'w1',
  tagIds: [],
  launchedAt: 1,
  endedAt: 2
}

function open(record: PastSession): LaunchRequest[] {
  const launches: LaunchRequest[] = []
  openPastSession(
    { id: record.id },
    {
      get: (id) => (id === record.id ? record : null),
      isDirectory: () => true,
      isLive: () => false,
      hasTranscript: () => true,
      runningElsewhere: () => false,
      tagExists: () => true,
      launch: (req) => (launches.push(req), { terminalId: 't' })
    }
  )
  return launches
}

describe('openPastSession and the scripted flags', () => {
  it('a record with both flags resumes with both on the request', () => {
    const [req] = open({ ...RECORD, scripted: true, canSend: true })
    expect(req).toMatchObject({ resumeSessionId: 'sess-A', scripted: true, canSend: true })
  })

  it('a record with neither key resumes with neither key', () => {
    const [req] = open(RECORD)
    expect(req).not.toHaveProperty('scripted')
    expect(req).not.toHaveProperty('canSend')
  })
})
