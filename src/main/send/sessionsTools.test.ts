// The `send_to_session` tool (spec 2026-12-21 scripted sessions, "MCP server"): what claude is
// listed, the caller's own session refused before the core, a bad argument refused without the
// text, and each answer of the core reaching claude as one fixed line per code.
import { describe, expect, it, vi } from 'vitest'
import type { SendRefusal } from './guardedSend'
import {
  NOT_SENT_LINES,
  SENT_TEXT,
  SESSIONS_TOOLS,
  createSessionsTools,
  notSentText,
  type SendToSession
} from './sessionsTools'

const CALLER = { sessionId: 'aaaaaaaa-0000-4000-8000-000000000001' }
const TARGET = 'aaaaaaaa-0000-4000-8000-000000000002'
const SEND_TO_SESSION = 'send_to_session'

function tools(answer: Awaited<ReturnType<SendToSession>> = { ok: true }): {
  t: ReturnType<typeof createSessionsTools>
  send: ReturnType<typeof vi.fn<SendToSession>>
} {
  const send = vi.fn<SendToSession>(() => Promise.resolve(answer))
  return { t: createSessionsTools({ sendToSession: send }), send }
}

const CORE_REFUSALS: SendRefusal[] = [
  'session_not_live',
  'session_not_scripted',
  'claude_untested',
  'input_not_ready',
  'input_has_draft',
  'input_recent',
  'send_in_progress',
  'send_not_confirmed',
  'send_left_in_box'
]

describe('send_to_session', () => {
  it('lists one tool taking a session id and a text, nothing else', () => {
    expect(SESSIONS_TOOLS).toEqual([SEND_TO_SESSION])
    const listed = tools().t.list(CALLER)
    expect(listed.map((d) => d.name)).toEqual([SEND_TO_SESSION])
    expect(listed[0]?.inputSchema).toEqual({
      type: 'object',
      properties: {
        sessionId: expect.objectContaining({ type: 'string' }),
        text: expect.objectContaining({ type: 'string' })
      },
      required: ['sessionId', 'text'],
      additionalProperties: false
    })
  })

  it('a sent text answers Sent. after the core sent it to the target', async () => {
    const { t, send } = tools({ ok: true })
    const out = await t.call(SEND_TO_SESSION, { sessionId: TARGET, text: 'claim 3' }, CALLER)
    expect(out).toEqual({ kind: 'result', text: SENT_TEXT, isError: false })
    expect(send).toHaveBeenCalledWith(TARGET, 'claim 3')
  })

  it('the caller’s own session is cannot_send_to_self, and the core is never called', async () => {
    const { t, send } = tools()
    const out = await t.call(SEND_TO_SESSION, { sessionId: CALLER.sessionId, text: 'hi' }, CALLER)
    expect(out).toEqual({
      kind: 'result',
      text: 'Not sent: cannot_send_to_self. A session cannot send to itself.',
      isError: true,
      code: 'cannot_send_to_self'
    })
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ['a control character', { sessionId: TARGET, text: 'MARK-1\u0007' }],
    ['a bare slash command', { sessionId: TARGET, text: '/MARK-1' }],
    ['a shell-mode line', { sessionId: TARGET, text: '!MARK-1' }],
    ['a blank text', { sessionId: TARGET, text: '   ' }],
    ['a text over the cap', { sessionId: TARGET, text: 'MARK-1'.repeat(100) }],
    ['an extra key', { sessionId: TARGET, text: 'MARK-1', enter: true }],
    ['no session id', { text: 'MARK-1' }],
    ['no arguments', undefined]
  ])('%s is invalid_request, with no core call and no echo of the text', async (_, args) => {
    const { t, send } = tools()
    const out = await t.call(SEND_TO_SESSION, args, CALLER)
    expect(out).toMatchObject({ kind: 'result', isError: true, code: 'invalid_request' })
    expect(out).toHaveProperty('text', expect.stringMatching(/^Not sent: invalid_request\. /))
    expect(JSON.stringify(out)).not.toContain('MARK-1')
    expect(send).not.toHaveBeenCalled()
  })

  it.each([...CORE_REFUSALS, 'session_not_found' as const])(
    'the core answering %s reaches claude as its fixed line, with the code to log',
    async (code) => {
      const { t } = tools({ ok: false, code })
      const out = await t.call(SEND_TO_SESSION, { sessionId: TARGET, text: 'MARK-2' }, CALLER)
      expect(out).toEqual({
        kind: 'result',
        text: `Not sent: ${code}. ${NOT_SENT_LINES[code]}.`,
        isError: true,
        code
      })
      expect(JSON.stringify(out)).not.toContain('MARK-2')
    }
  )

  it('the lines named by the plan are the ones claude reads', () => {
    expect(notSentText('input_has_draft')).toBe(
      'Not sent: input_has_draft. The operator has a draft in that session; try again later.'
    )
    expect(notSentText('send_left_in_box')).toBe(
      "Not sent: send_left_in_box. Your text may still be in that session's prompt; the operator must clear it."
    )
  })

  it('every line is one sentence with no trailing period of its own', () => {
    for (const line of Object.values(NOT_SENT_LINES)) {
      expect(line).not.toMatch(/[.\n]$/)
      expect(line).not.toContain('\n')
    }
  })

  it('an unknown tool name is invalid params, with no core call', async () => {
    const { t, send } = tools()
    expect(await t.call('send_to_phone', { sessionId: TARGET, text: 'x' }, CALLER)).toEqual({
      kind: 'invalid_params'
    })
    expect(send).not.toHaveBeenCalled()
  })
})
