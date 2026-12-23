// The remote command list: every phone command in the spec order, with the two existing catalog
// reads included as they are, and the HTTP list unchanged.
import { describe, expect, it } from 'vitest'
import { apiCommands } from '../../api/commands'
import { templatesListCommand } from '../../api/commands/templatesList'
import { workspacesListCommand } from '../../api/commands/workspacesList'
import { remoteCommands } from './index'

describe('remoteCommands', () => {
  it('is the phone command list, in the spec order', () => {
    expect(remoteCommands.map((c) => c.id)).toEqual([
      'sessions.list',
      'sessions.launch',
      'sessions.archive',
      'sessions.delete',
      'sessions.rename',
      'sessions.seen',
      'sessions.newInPlace',
      'templates.list',
      'workspaces.list',
      'folders.recent',
      'past.list',
      'past.open',
      'sessions.tag',
      'past.tag',
      'chat.page',
      'chat.item',
      'chat.send',
      'chat.stop'
    ])
  })
  it('includes the existing templates.list and workspaces.list objects as they are', () => {
    expect(remoteCommands).toContain(templatesListCommand)
    expect(remoteCommands).toContain(workspacesListCommand)
  })
  it('keeps the HTTP list its own (the HTTP Past session commands are separate objects)', () => {
    expect(apiCommands.map((c) => c.id)).toEqual([
      'sessions.create',
      'sessions.list',
      'sessions.get',
      'sessions.events',
      'sessions.send',
      'workspaces.list',
      'templates.list',
      'past.list',
      'past.open'
    ])
  })
})
