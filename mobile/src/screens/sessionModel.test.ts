import { describe, expect, it } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import { ageLabel, cardLabel, pendingCommand, showsApproval, statusOf } from './sessionModel'

const base: RemoteSession = {
  id: 's1',
  sessionName: 'android remote',
  projectPath: '/p',
  status: 'NeedsPermission',
  column: 'needs-you',
  enteredColumnAt: 0,
  pid: 1,
  workspaceId: 'w',
  tagIds: [],
  terminalId: 't1',
  pendingToolName: 'Bash',
  pendingToolDetail: 'npm run test'
}

describe('showsApproval (spec §9: Allow and Deny)', () => {
  it('shows for NeedsPermission with an ordinary tool', () => {
    expect(showsApproval(base)).toBe(true)
  })

  it('shows for NeedsPermission with no tool name', () => {
    const { pendingToolName, ...noTool } = base
    expect(pendingToolName).toBe('Bash')
    expect(showsApproval(noTool)).toBe(true)
  })

  it('hides for a question prompt (AskUserQuestion): the operator types', () => {
    expect(showsApproval({ ...base, pendingToolName: 'AskUserQuestion' })).toBe(false)
  })

  it.each(['NeedsAttention', 'Working', 'WaitingForInput'])('hides for %s', (status) => {
    expect(showsApproval({ ...base, status })).toBe(false)
  })

  it('hides when the session is unknown', () => {
    expect(showsApproval(undefined)).toBe(false)
  })
})

describe('statusOf', () => {
  it('maps the column to a status shape', () => {
    expect(statusOf(base)).toBe('needs')
    expect(statusOf({ ...base, column: 'working' })).toBe('working')
    expect(statusOf({ ...base, column: 'idle' })).toBe('idle')
  })
})

describe('ageLabel', () => {
  it.each([
    [0, 'Now'],
    [59_000, 'Now'],
    [2 * 60_000, '2 min'],
    [61 * 60_000, '1 h'],
    [50 * 3_600_000, '2 d']
  ])('%i ms is %s', (ms, label) => {
    expect(ageLabel(0, ms)).toBe(label)
  })

  it('never goes negative when the clocks disagree', () => {
    expect(ageLabel(10_000, 0)).toBe('Now')
  })
})

describe('pendingCommand and cardLabel', () => {
  it('joins the tool and its detail', () => {
    expect(pendingCommand(base)).toBe('Bash: npm run test')
    expect(pendingCommand({ ...base, pendingToolDetail: undefined })).toBe('Bash')
    expect(pendingCommand({ ...base, pendingToolName: undefined })).toBeNull()
  })

  it('reads name, status, command, workspace and age', () => {
    expect(cardLabel(base, 'claude-watcher', 120_000)).toBe(
      'android remote, Needs you, Bash: npm run test, claude-watcher, 2 min'
    )
  })
})
