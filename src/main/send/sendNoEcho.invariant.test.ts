// Invariant I5, the echo part (spec 2026-12-21 "Invariants", approved by the owner at
// approve-spec). Owner tasks: Task 7 (the `send_to_session` MCP tool) and Task 8 (the
// `sessions.send` API command and the core's wiring).
// I5: caller text is never in a log line, an error body or an MCP result. A marker text goes in
// twice, once invalid (`MARK-7f3a` + BEL: refused by the text rule) and once valid (refused by a
// scripted card that is not ready): the API's 400 and 409 bodies, the MCP results and every line
// the server, the API context, the core and the console saw hold no `MARK-7f3a`.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiCommands } from '../api/commands'
import { call, makeFakeContext, startTestServer } from '../api/testSupport'
import type { ApiServer } from '../api/apiServer'
import { createSessionsTools } from './sessionsTools'
import { RIG_SESSION, stillCardSendToSession } from './test/coreRig'

const MARKER = 'MARK-7f3a'
const INVALID = `${MARKER}\u0007`
const VALID = MARKER
const SESSION = RIG_SESSION
const CALLER = 'aaaaaaaa-0000-4000-8000-000000000002'

let server: ApiServer | null = null
afterEach(() => {
  server?.close()
  server = null
  vi.restoreAllMocks()
})

/** Every console line, captured (the core, the server and the tool may log through it). */
function captureConsole(): string[] {
  const lines: string[] = []
  const keep = (...args: unknown[]): void => {
    lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
  }
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation(keep)
  }
  return lines
}

/** A SCRIPTED card waiting on a permission prompt: a valid text is refused (`input_not_ready`,
 *  a 409) after the scripted check, so it reaches deeper than the 403. */
function notReadyCore(coreLog: string[]): ReturnType<typeof stillCardSendToSession> {
  return stillCardSendToSession({ scripted: true, status: 'NeedsPermission', log: coreLog })
}

describe('I5: the caller text is never echoed', () => {
  it('the API 400 and 409 bodies and every log line hold no marker', async () => {
    const consoleLines = captureConsole()
    const coreLog: string[] = []
    const serverLog: string[] = []
    const core = notReadyCore(coreLog)
    const f = makeFakeContext()
    const started = await startTestServer(
      apiCommands,
      { ...f.ctx, sendToSession: core.sendToSession },
      { log: (m) => serverLog.push(m) }
    )
    server = started.server
    const path = `/v1/sessions/${SESSION}/messages`
    const invalid = await call(started.url, 'POST', path, {
      body: JSON.stringify({ text: INVALID })
    })
    const valid = await call(started.url, 'POST', path, { body: JSON.stringify({ text: VALID }) })
    core.dispose()
    expect([invalid.status, valid.status]).toEqual([400, 409])
    const seen = [invalid.text, valid.text, ...serverLog, ...f.log, ...coreLog, ...consoleLines]
    expect(seen.filter((line) => line.includes(MARKER))).toEqual([])
  })

  it('the MCP results and every log line hold no marker', async () => {
    const consoleLines = captureConsole()
    const coreLog: string[] = []
    const core = notReadyCore(coreLog)
    const tools = createSessionsTools({ sendToSession: core.sendToSession })
    const outcomes = [
      await tools.call(
        'send_to_session',
        { sessionId: SESSION, text: INVALID },
        { sessionId: CALLER }
      ),
      await tools.call(
        'send_to_session',
        { sessionId: SESSION, text: VALID },
        { sessionId: CALLER }
      )
    ]
    core.dispose()
    const seen = [...outcomes.map((o) => JSON.stringify(o)), ...coreLog, ...consoleLines]
    expect(seen.filter((line) => line.includes(MARKER))).toEqual([])
    // The valid marker was refused by the card, not by the schema: the test reached the core.
    expect(outcomes[1]).toHaveProperty(
      'text',
      expect.stringMatching(/^Not sent: input_not_ready\./)
    )
  })
})
