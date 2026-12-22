// Scripted sessions (ADR 0005, F18 Task 6, R24): `scripted` is state, so both API projections
// (GET /v1/sessions, GET /v1/sessions/{id} and the SSE frames) carry it when on, and no key when
// off.
import { describe, expect, it } from 'vitest'
import type { SessionUpdatedEvent } from '../../shared/ipc/contract'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { projectApiSession, projectApiSessionFromEvent } from './apiSession'

const source = { columnOf: () => 'working' as const, enteredColumnAt: () => 42 }
const EVENT: SessionUpdatedEvent = {
  type: 'session.updated',
  id: 's1',
  sessionName: 'n',
  projectPath: '/w',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 42,
  pid: 1,
  workspaceId: 'default',
  tagIds: []
}

describe('projectApiSession and scripted', () => {
  it('a scripted session projects with scripted: true', () => {
    expect(projectApiSession(launchedSession('s1', { scripted: true }), source)).toMatchObject({
      id: 's1',
      scripted: true
    })
  })

  it('a plain session projects with no scripted key', () => {
    const projected = projectApiSession(launchedSession('s1'), source)
    expect(projected).not.toBeNull()
    expect(projected).not.toHaveProperty('scripted')
  })
})

describe('projectApiSessionFromEvent and scripted', () => {
  it('a scripted delta projects with scripted: true', () => {
    expect(projectApiSessionFromEvent({ ...EVENT, scripted: true })).toMatchObject({
      id: 's1',
      scripted: true
    })
  })

  it('a plain delta projects with no scripted key', () => {
    const projected = projectApiSessionFromEvent(EVENT)
    expect(projected).not.toBeNull()
    expect(projected).not.toHaveProperty('scripted')
  })
})
