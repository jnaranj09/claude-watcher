// The one tool the files MCP server serves (spec 2026-11-27 file transfer §2): `send_to_phone`,
// which offers one file of the PC to the paired phone. The caller is an AI agent sending arbitrary
// input, so its arguments pass one `.strict()` Zod `safeParse` (`invalid_params`).
//
// A relative path resolves against the calling session's own folder, main's record of it (never
// the tool's word). The offer store (`OfferStore.offer`) resolves the real path, fences it (nothing
// inside `<userData>` but `uploads/`) and checks it; its refusal codes reach claude as the result's
// text. The session's folder, its terminal and the pairing are read when the tool is called: spawn
// extras are fixed at launch, so a session started before pairing still gets the tool and answers
// `no_phone` until a phone is paired. A session main no longer knows (no folder or no terminal)
// answers `not_found` and logs `session_not_found`. Results and logs never carry the path.
import { isAbsolute, resolve } from 'node:path'
import { z } from 'zod'
import { FILE_MAX_BYTES } from '../../shared/remote/files'
import type { McpToolDef, McpToolOutcome, McpTools } from '../mcp/mcpEndpoint'
import type { OfferStore } from './types'

export type FilesGrant = { sessionId: string }

export const FILES_MCP_SERVER_NAME = 'claude-watcher-files'
export const FILES_TOOLS = ['send_to_phone'] as const
const [SEND_TO_PHONE] = FILES_TOOLS

/** What claude reads when the offer is made. */
const OFFERED_TO_PHONE = 'Offered to the phone.'
/** Longer than any real path the OS takes (Linux `PATH_MAX`). */
const PATH_MAX = 4096

const SendToPhoneArgsSchema = z.object({ path: z.string().min(1).max(PATH_MAX) }).strict()

const SEND_TO_PHONE_DEF: McpToolDef = {
  name: SEND_TO_PHONE,
  description:
    "Offer one file on this computer to the operator's paired phone, where they can download it. " +
    "A relative path is read from this session's folder. " +
    `At most ${FILE_MAX_BYTES / (1024 * 1024)} MB.`,
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: "The file's path, absolute or relative." }
    },
    required: ['path'],
    additionalProperties: false
  }
}

/** `text` is the code claude reads; `code` is what the endpoint logs. */
const refused = (text: string, code: string = text): McpToolOutcome => ({
  kind: 'result',
  text,
  isError: true,
  code
})

export function createFilesTools(deps: {
  offers: Pick<OfferStore, 'offer'>
  folderOf(sessionId: string): string | null
  terminalIdFor(sessionId: string): string | null
  phonePaired(): boolean
}): McpTools<FilesGrant> {
  function sendToPhone(args: unknown, grant: FilesGrant): McpToolOutcome {
    const parsed = SendToPhoneArgsSchema.safeParse(args)
    if (!parsed.success) return { kind: 'invalid_params' }
    if (!deps.phonePaired()) return refused('no_phone')
    const terminalId = deps.terminalIdFor(grant.sessionId)
    const folder = deps.folderOf(grant.sessionId)
    if (terminalId === null || folder === null) return refused('not_found', 'session_not_found')
    const { path } = parsed.data
    const absolute = isAbsolute(path) ? path : resolve(folder, path)
    const out = deps.offers.offer(grant.sessionId, terminalId, absolute)
    if (!out.ok) return refused(out.code)
    return { kind: 'result', text: OFFERED_TO_PHONE, isError: false }
  }

  return {
    list: () => [SEND_TO_PHONE_DEF],
    call: (name, args, grant) =>
      name === SEND_TO_PHONE ? sendToPhone(args, grant) : { kind: 'invalid_params' }
  }
}
