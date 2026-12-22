// ONE core behind both doors (ruling R25): an API `sessions.send` and an MCP `send_to_session`
// to one terminal, in flight together, paste once; the other is `send_in_progress`. Real server,
// real tool, real `createSendWiring` adapter; only the hub and the terminal are fakes.
import { afterEach, describe, expect, it } from 'vitest'
import type { Session } from '../../shared/schemas/session'
import { apiCommands } from '../api/commands'
import type { ApiServer } from '../api/apiServer'
import { call, makeFakeContext, startTestServer } from '../api/testSupport'
import { createSendWiring } from './sendWiring'
import { createSessionsTools } from './sessionsTools'
import { fastClock } from './test/coreRig'
import { createFakeClaude } from './test/fakeClaude'

const SESSION = 'aaaaaaaa-0000-4000-8000-000000000001'
const CALLER = 'aaaaaaaa-0000-4000-8000-000000000002'
const TERMINAL = 'term-1'
const TEXT = 'claim 3'

let server: ApiServer | null = null
afterEach(() => {
  server?.close()
  server = null
})

describe('one send core for both doors', () => {
  it('an API send and an MCP send together: one paste, one send_in_progress', async () => {
    const fake = createFakeClaude({ now: () => Date.now() })
    const writes: string[] = []
    // The screen reads wait here, so the winner is still in flight when the loser arrives.
    let held: Array<() => void> | null = []
    const wiring = createSendWiring({
      hub: () => ({
        terminalIdFor: () => TERMINAL,
        sessionIdForTerminal: () => SESSION,
        getSession: () => ({ scripted: true, status: 'WaitingForInput' }) as Session,
        questionOpenFor: () => false
      }),
      terminals: () => ({
        readScreen: (_id, cb) => {
          const answer = (): void => {
            while (fake.step());
            fake.draw()
            cb(fake.screen())
          }
          if (held === null) answer()
          else held.push(answer)
        },
        writeSend: (_id, data) => {
          writes.push(data)
          fake.write(data)
          return true
        }
      }),
      operatorInput: { lastWriteAt: () => null, writesSince: () => 0 },
      version: { last: () => '2.1.353 (Claude Code)', read: () => null },
      timers: fastClock(),
      log: () => {}
    })
    const f = makeFakeContext()
    const started = await startTestServer(apiCommands, {
      ...f.ctx,
      sendToSession: wiring.sendToSession
    })
    server = started.server
    const tools = createSessionsTools({ sendToSession: wiring.sendToSession })

    const api = call(started.url, 'POST', `/v1/sessions/${SESSION}/messages`, {
      body: JSON.stringify({ text: TEXT })
    }).then((r) => `api ${r.status} ${r.text}`)
    const mcp = tools
      .call('send_to_session', { sessionId: SESSION, text: TEXT }, { sessionId: CALLER })
      .then((o) => `mcp ${JSON.stringify(o)}`)

    const loser = await Promise.race([api, mcp])
    expect(loser).toContain('send_in_progress')
    const waiting = held
    held = null
    for (const answer of waiting) answer()
    const outcomes = await Promise.all([api, mcp])
    expect(outcomes.filter((o) => o.includes('send_in_progress'))).toHaveLength(1)
    expect(outcomes.filter((o) => /"sent":true|"Sent\."/.test(o))).toHaveLength(1)
    expect(writes).toEqual([`\x1b[200~${TEXT}\x1b[201~`, '\r'])
    wiring.dispose()
  })
})
