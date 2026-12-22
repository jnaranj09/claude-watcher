// `POST /v1/sessions/{id}/messages` through the REAL server: the status each answer of the one
// send adapter (`ctx.sendToSession`) gets, the strict body, and the published document. The
// refusals themselves are the core's (`send/guardedSend.test.ts`); no card is read here (R13).
import { afterEach, describe, expect, it } from 'vitest'
import { API_ERROR_CODES } from '../../../shared/schemas/api'
import type { SendToSession } from '../../send/sessionsTools'
import type { ApiServer } from '../apiServer'
import { buildOpenApiDocument } from '../openapi'
import { call, makeFakeContext, startTestServer } from '../testSupport'
import { apiCommands } from './index'

const PATH = '/v1/sessions/sess-9/messages'
const TEXT = 'MARK-9 claim 3'

let server: ApiServer | null = null
afterEach(() => {
  server?.close()
  server = null
})

type Answer = Awaited<ReturnType<SendToSession>>

async function start(answer: Answer): Promise<{
  url: string
  calls: Array<[string, string]>
  log: string[]
}> {
  const calls: Array<[string, string]> = []
  const log: string[] = []
  const f = makeFakeContext({ seam: null, launcher: null })
  const started = await startTestServer(
    apiCommands,
    {
      ...f.ctx,
      sendToSession: (id, text) => {
        calls.push([id, text])
        return Promise.resolve(answer)
      }
    },
    { log: (m) => log.push(m) }
  )
  server = started.server
  return { url: started.url, calls, log }
}

const body = (value: unknown): { body: string } => ({ body: JSON.stringify(value) })

describe('POST /v1/sessions/{id}/messages', () => {
  it('answers 202 { sent: true } and hands the id and text to the adapter, with no window', async () => {
    const s = await start({ ok: true })
    const r = await call(s.url, 'POST', PATH, body({ text: TEXT }))
    expect(r.status).toBe(202)
    expect(JSON.parse(r.text)).toEqual({ sent: true })
    expect(s.calls).toEqual([['sess-9', TEXT]])
  })

  it.each([
    ['session_not_found', 404],
    ['session_not_scripted', 403],
    ['session_not_live', 409],
    ['claude_untested', 409],
    ['input_not_ready', 409],
    ['input_has_draft', 409],
    ['input_recent', 409],
    ['send_in_progress', 409],
    ['send_not_confirmed', 409],
    ['send_left_in_box', 409]
  ] as const)('answers %s as %i, the code alone', async (code, status) => {
    const s = await start({ ok: false, code })
    const r = await call(s.url, 'POST', PATH, body({ text: TEXT }))
    expect(r.status).toBe(status)
    expect(JSON.parse(r.text)).toEqual({ error: { code } })
    expect(s.log.join('\n')).not.toContain('MARK-9')
  })

  it.each([
    ['an empty text', { text: '' }, 'text'],
    ['a control character', { text: 'MARK-9\u0007' }, 'text'],
    ['a bare slash command', { text: '/MARK-9' }, 'text'],
    ['no text', {}, 'text'],
    ['an extra key', { text: TEXT, submit: true }, '(root)']
  ])('%s is 400 with the path only, and nothing is sent', async (_name, value, path) => {
    const s = await start({ ok: true })
    const r = await call(s.url, 'POST', PATH, body(value))
    expect(r.status).toBe(400)
    expect(JSON.parse(r.text)).toEqual({ error: { code: 'invalid_request', path } })
    expect(s.calls).toEqual([])
    expect(s.log.join('\n')).not.toContain('MARK-9')
  })

  it('needs the bearer token, and nothing is sent without it', async () => {
    const s = await start({ ok: true })
    const r = await call(s.url, 'POST', PATH, { ...body({ text: TEXT }), token: null })
    expect(r.status).toBe(401)
    expect(s.calls).toEqual([])
  })

  it('is published with its statuses, its text rules and which refusals to retry', () => {
    const doc = buildOpenApiDocument(apiCommands, { port: 1, version: '1' }) as unknown as {
      paths: Record<
        string,
        Record<
          string,
          { operationId: string; description: string; responses: Record<string, unknown> }
        >
      >
      components: { schemas: Record<string, { properties: { text: { description: string } } }> }
    }
    const op = doc.paths['/v1/sessions/{id}/messages']?.['post']
    expect(op?.operationId).toBe('sessions.send')
    expect(Object.keys(op?.responses ?? {})).toEqual(['202', '400', '401', '403', '404', '409'])
    expect(op?.responses['403']).toMatchObject({ description: 'Forbidden' })
    // Every refusal the route can answer is named in its description.
    const refusals = API_ERROR_CODES.slice(
      API_ERROR_CODES.indexOf('session_not_live'),
      API_ERROR_CODES.indexOf('send_left_in_box') + 1
    )
    for (const code of refusals) expect(op?.description).toContain(`\`${code}\``)
    expect(doc.components.schemas['SessionsSendBody']?.properties.text.description).toContain(
      'control characters'
    )
  })
})
