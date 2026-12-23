// The phone's command list (spec 2026-11-25 §8). The same `defineCommand` building block as the HTTP
// list, on its OWN list: `apiCommands` (and its router and OpenAPI) are unchanged. The existing
// `templates.list` and `workspaces.list` objects are included as they are.
import type { AnyApiCommand } from '../../api/registry'
import { templatesListCommand } from '../../api/commands/templatesList'
import { workspacesListCommand } from '../../api/commands/workspacesList'
import { sessionsListCommand } from './sessionsList'
import { sessionsLaunchCommand } from './sessionsLaunch'
import { sessionsArchiveCommand } from './sessionsArchive'
import { sessionsDeleteCommand } from './sessionsDelete'
import { sessionsRenameCommand } from './sessionsRename'
import { sessionsSeenCommand } from './sessionsSeen'
import { sessionsNewInPlaceCommand } from './sessionsNewInPlace'
import { foldersRecentCommand } from './foldersRecent'
import { pastListCommand } from './pastList'
import { pastOpenCommand } from './pastOpen'
import { sessionsTagCommand } from './sessionsTag'
import { pastTagCommand } from './pastTag'
import { chatPageCommand } from './chatPage'
import { chatItemCommand } from './chatItem'
import { chatSendCommand } from './chatSend'
import { chatStopCommand } from './chatStop'

export const remoteCommands: readonly AnyApiCommand[] = [
  sessionsListCommand,
  sessionsLaunchCommand,
  sessionsArchiveCommand,
  sessionsDeleteCommand,
  sessionsRenameCommand,
  sessionsSeenCommand,
  sessionsNewInPlaceCommand,
  templatesListCommand,
  workspacesListCommand,
  foldersRecentCommand,
  pastListCommand,
  pastOpenCommand,
  sessionsTagCommand,
  pastTagCommand,
  chatPageCommand,
  chatItemCommand,
  chatSendCommand,
  chatStopCommand
]
