// Invariant I1 through both doors (spec 2026-12-21 "Invariants", approved by the owner at
// approve-spec). Owner tasks: Task 7 (the `send_to_session` MCP tool, `sessionsTools.ts`) and
// Task 8 (the `sessions.send` API command and `ApiContext.sendToSession`).
// I1: a send to a card that is not `scripted` never writes to its pty. Here both doors run on ONE
// real core (`createGuardedSend`) whose `write` is a spy, through a small `sendToSession` adapter
// (session id → terminal id, as main's wiring resolves it): the HTTP door answers 403
// `session_not_scripted`, the MCP door an error result that starts `Not sent: session_not_scripted.`,
// and the spy sees zero writes, for any status and any valid text.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { afterEach, describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { apiCommands } from '../api/commands'
import { call, makeFakeContext, startTestServer } from '../api/testSupport'
import type { ApiServer } from '../api/apiServer'
import { createSessionsTools } from './sessionsTools'
import { RIG_SESSION, RIG_STATUSES, stillCardSendToSession, validSendTextArb } from './test/coreRig'

const CALLER = 'aaaaaaaa-0000-4000-8000-000000000002'
/** An async property of many runs gets room beyond Vitest's 5 s default. */
const PROPERTY_TIMEOUT_MS = 30_000

let server: ApiServer | null = null
afterEach(() => {
  server?.close()
  server = null
})

describe('I1 through the doors: a card that is not scripted is never written to', () => {
  it(
    'POST /v1/sessions/{id}/messages answers 403 session_not_scripted with zero writes',
    async () => {
      const writes: string[] = []
      // R1: `scripted` absent on the card is off; the core's deps report it as false.
      let current = stillCardSendToSession({ scripted: false, status: 'WaitingForInput', writes })
      const f = makeFakeContext()
      const started = await startTestServer(apiCommands, {
        ...f.ctx,
        sendToSession: (id, text) => current.sendToSession(id, text)
      })
      server = started.server
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...RIG_STATUSES),
          validSendTextArb,
          async (status, text) => {
            current = stillCardSendToSession({ scripted: false, status, writes })
            const r = await call(started.url, 'POST', `/v1/sessions/${RIG_SESSION}/messages`, {
              body: JSON.stringify({ text })
            })
            current.dispose()
            expect(r.status).toBe(403)
            expect(JSON.parse(r.text)).toEqual({ error: { code: 'session_not_scripted' } })
            expect(writes).toEqual([])
          }
        ),
        { numRuns: 100 }
      )
    },
    PROPERTY_TIMEOUT_MS
  )

  it(
    'send_to_session answers "Not sent: session_not_scripted." with zero writes',
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...RIG_STATUSES),
          validSendTextArb,
          async (status, text) => {
            const writes: string[] = []
            const core = stillCardSendToSession({ scripted: false, status, writes })
            const tools = createSessionsTools({ sendToSession: core.sendToSession })
            const outcome = await tools.call(
              'send_to_session',
              { sessionId: RIG_SESSION, text },
              { sessionId: CALLER }
            )
            core.dispose()
            expect(outcome).toMatchObject({ kind: 'result', isError: true })
            expect(outcome).toHaveProperty(
              'text',
              expect.stringMatching(/^Not sent: session_not_scripted\./)
            )
            expect(writes).toEqual([])
          }
        ),
        { numRuns: 300 }
      )
    },
    PROPERTY_TIMEOUT_MS
  )
})
