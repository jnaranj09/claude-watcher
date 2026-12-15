// The phone's remote commands (spec §8) over `client.request`, each answer checked with the
// schema main validated it against (fail-closed: an answer that does not parse is an error, and
// nothing of it is logged). A screen catches the error and shows one of the `WORDS.*Failed` lines.
import {
  ApiTemplateListSchema,
  ApiWorkspaceListSchema,
  FoldersRecentOutputSchema,
  TerminalIdBodySchema,
  type ApiTemplate,
  type ApiWorkspace
} from '@shared/schemas/api'
import { TagToggleOutputSchema, type TagToggle } from '@shared/schemas/tag'
import { PastListOutputSchema, type RemotePastSession } from '@shared/schemas/pastSession'
import type { Client } from '../connection/client'

type Requester = Pick<Client, 'request'>

export type Folder = { recent: string } | { typed: string }

export class BadAnswerError extends Error {
  constructor(command: string) {
    super(`bad_answer ${command}`)
    this.name = 'BadAnswerError'
  }
}

function check<T>(command: string, parsed: { success: true; data: T } | { success: false }): T {
  if (!parsed.success) throw new BadAnswerError(command)
  return parsed.data
}

export async function loadWorkspaces(client: Requester): Promise<ApiWorkspace[]> {
  return check(
    'workspaces.list',
    ApiWorkspaceListSchema.safeParse(await client.request('workspaces.list'))
  )
}

export async function loadTemplates(client: Requester): Promise<ApiTemplate[]> {
  return check(
    'templates.list',
    ApiTemplateListSchema.safeParse(await client.request('templates.list'))
  )
}

export async function loadRecentFolders(client: Requester): Promise<string[]> {
  const out = check(
    'folders.recent',
    FoldersRecentOutputSchema.safeParse(await client.request('folders.recent'))
  )
  return out.folders
}

export interface LaunchRequest {
  /** Absent: a plain claude in the folder (the desktop's folder pick). */
  templateId?: string
  /** The workspace the phone shows: the card lands there. */
  workspaceId?: string
  name: string
  folder: Folder
  /** A template launch sends its `promptVersion` on both kinds; a plain launch sends `skip` alone. */
  prompt:
    | { kind: 'run'; args: string[]; promptVersion: string }
    | { kind: 'skip'; promptVersion?: string }
}

/** Starts a session; resolves with the new terminal's id (the phone opens it). */
export async function launchSession(client: Requester, request: LaunchRequest): Promise<string> {
  const out = check(
    'sessions.launch',
    TerminalIdBodySchema.safeParse(await client.request('sessions.launch', { body: request }))
  )
  return out.terminalId
}

/** `New session` in a dead session's place; resolves with the terminal id (the same one). */
export async function newInPlace(client: Requester, terminalId: string): Promise<string> {
  const out = check(
    'sessions.newInPlace',
    TerminalIdBodySchema.safeParse(
      await client.request('sessions.newInPlace', { body: { terminalId } })
    )
  )
  return out.terminalId
}

export async function archiveSession(client: Requester, terminalId: string): Promise<void> {
  await client.request('sessions.archive', { body: { terminalId } })
}

export async function deleteSession(
  client: Requester,
  terminalId: string,
  sessionId: string | null
): Promise<void> {
  await client.request('sessions.delete', { body: { terminalId, sessionId } })
}

export async function renameSession(client: Requester, id: string, name: string): Promise<void> {
  await client.request('sessions.rename', { body: { id, name } })
}

export async function markSeen(client: Requester, id: string): Promise<void> {
  await client.request('sessions.seen', { body: { id } })
}

/** The ended sessions of one workspace, newest end first (main sorts and filters). */
export async function loadPastSessions(
  client: Requester,
  workspaceId: string
): Promise<RemotePastSession[]> {
  const out = check(
    'past.list',
    PastListOutputSchema.safeParse(await client.request('past.list', { body: { workspaceId } }))
  )
  return out.sessions
}

/** Resumes a past session on the desktop; resolves with its terminal's id (the phone opens it). */
export async function openPastSession(client: Requester, id: string): Promise<string> {
  const out = check(
    'past.open',
    TerminalIdBodySchema.safeParse(await client.request('past.open', { body: { id } }))
  )
  return out.terminalId
}

/** Turns one tag on or off on a live session; resolves with the session's tags after the write.
 *  A refusal rejects with `RpcError` carrying main's code (`tag_not_found`, `tag_out_of_scope`,
 *  `session_not_found`, `store_write_failed`), as `renameSession` does. */
export async function tagLiveSession(client: Requester, req: TagToggle): Promise<string[]> {
  const out = check(
    'sessions.tag',
    TagToggleOutputSchema.safeParse(await client.request('sessions.tag', { body: req }))
  )
  return out.tagIds
}

/** The same for a past record (`past.tag`; `already_open` when the record is live again). */
export async function tagPastSession(client: Requester, req: TagToggle): Promise<string[]> {
  const out = check(
    'past.tag',
    TagToggleOutputSchema.safeParse(await client.request('past.tag', { body: req }))
  )
  return out.tagIds
}
