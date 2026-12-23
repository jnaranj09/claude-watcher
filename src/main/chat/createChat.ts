// Builds the phone Chat service with its real dependencies (spec 2026-12-16 "Main"): the one
// place `realpathSync`, `locateTranscript`, the node file reader, the `marked` lexer, the clock and
// claude's projects folder meet the pure chat modules; `createChatActivity` does the same for the
// activity watch, with the real timers. `index.ts` only calls these once the hub exists.
// No `electron` import here (guard: `tests/main/chatLayers.guard.test.ts`).
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { claudeConfigDir } from '../pty/claudeSessionFile'
import { locateTranscript, transcriptLookupDepsFromFs } from '../pty/claudeTranscript'
import type { SessionHub } from '../hub/sessionHub'
import type { TerminalManager } from '../pty/terminalManager'
import { createActivityWatch, type ActivityWatch } from './activityWatch'
import { createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import { createChatService, type ChatRefusal, type ChatService } from './chatPage'
import { nodeChatFs } from './chatReader'
import { createChatSource } from './chatSource'

/** The answer while there is no service (no hub, SMOKE): the session is not known. */
export const CHAT_NO_SERVICE: ChatRefusal = { ok: false, status: 404, code: 'session_not_found' }

export interface CreateChatDeps {
  hub: Pick<SessionHub, 'sessionIdForTerminal' | 'transcriptGrown' | 'onBoardEvent'>
  past: { has(id: string): boolean }
  log(line: string): void
}

/** The service. A removed session's cached path is dropped as its `session.removed` passes. */
export function createChat(deps: CreateChatDeps): ChatService {
  const source = createChatSource({
    projectsDir: join(claudeConfigDir(), 'projects'),
    realpath: (p) => realpathSync(p),
    locate: (id) => locateTranscript(transcriptLookupDepsFromFs(), id),
    hub: deps.hub,
    past: deps.past,
    log: deps.log
  })
  deps.hub.onBoardEvent(({ event }) => {
    if (event.type === 'session.removed') source.forget(event.id)
  })
  return createChatService({
    source,
    fs: nodeChatFs,
    lexer: (src) => Lexer.lex(src),
    clock: Date.now,
    lexCache: createLexCache(),
    log: deps.log
  })
}

export interface ChatActivityDeps {
  hub: Pick<SessionHub, 'sessionIdForTerminal' | 'getSession'>
  terminals: Pick<TerminalManager, 'readScreen'>
}

/** A socket's activity watch: it watches a terminal only while its card is `Working`. */
export function createChatActivity(
  deps: ChatActivityDeps
): (send: (terminalId: string, quietMs: number | null) => void) => ActivityWatch {
  const isWorking = (terminalId: string): boolean => {
    const sessionId = deps.hub.sessionIdForTerminal(terminalId)
    return sessionId !== null && deps.hub.getSession(sessionId)?.status === 'Working'
  }
  return (send) => {
    // One watch runs one interval at a time, so its handle is kept here, typed.
    let interval: NodeJS.Timeout | undefined
    return createActivityWatch(
      {
        readScreen: (terminalId, cb) => deps.terminals.readScreen(terminalId, cb),
        isWorking,
        timers: {
          now: Date.now,
          setInterval: (cb, ms) => (interval = setInterval(cb, ms)),
          clearInterval: () => clearInterval(interval)
        }
      },
      send
    )
  }
}
