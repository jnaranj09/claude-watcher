// The words under a terminal's name: the only status line of the Chat screen (spec 2026-12-23
// "Phone"), so a status is never drawn as live while the desktop does not answer.
import { expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { ConnectionState } from '../connection/state'
import { WORDS } from '../copy'
import { screenStatusLine } from './sessionModel'

const card = (over: Partial<RemoteSession>): RemoteSession => ({
  id: 's1',
  sessionName: 'one',
  projectPath: '/p',
  status: 'Working',
  column: 'working',
  enteredColumnAt: 1,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: 't1',
  ...over
})
const working = card({})
const needs = (tool?: string): RemoteSession =>
  card({
    status: 'NeedsPermission',
    column: 'needs-you',
    ...(tool === undefined ? {} : { pendingToolName: tool })
  })

it.each<[string, ConnectionState, RemoteSession | undefined, string | undefined]>([
  ['Working', 'connected', working, 'Working'],
  ['Idle', 'connected', card({ status: 'YourTurn', column: 'idle' }), 'Idle'],
  ['a waiting tool', 'connected', needs('Bash'), 'Needs you · Bash'],
  ['no tool name', 'connected', needs(), 'Needs you'],
  ['an empty tool name', 'connected', needs(''), 'Needs you'],
  ['no card', 'connected', undefined, undefined],
  ['connecting', 'connecting', working, WORDS.connecting],
  ['no answer', 'noAnswer', working, WORDS.lastKnownScreen],
  ['no answer, claude waits', 'noAnswer', needs('Bash'), WORDS.lastKnownScreen]
])('%s', (_name, state, session, line) => {
  expect(screenStatusLine(state, session)).toBe(line)
})
