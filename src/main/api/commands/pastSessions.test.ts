// `GET /v1/past-sessions` and `POST /v1/past-sessions/{id}/open` over the REAL API server
// (`port: 0`): a script lists the archived cards and reopens one by record id. The Open goes
// through the same answer as the phone's `past.open` (`api/pastSessions.ts`).
import { afterEach, describe, expect, it } from 'vitest'
import type { PastSession } from '../../../shared/schemas/pastSession'
import type { Workspace } from '../../../shared/schemas/workspace'
import { REMOTE_ERROR_CODES } from '../../../shared/remote/protocol'
import type { PastSessionOpenCode } from '../../pty/pastSessionOpen'
import type { ApiServer } from '../apiServer'
import type { ApiContext } from '../registry'
import { call, makeFakeContext, startTestServer, type Reply } from '../testSupport'
import { apiCommands } from './index'
import { buildOpenApiDocument } from '../openapi'
import { openPastSessionForCaller } from '../pastSessions'

const W1: Workspace = { id: 'w1', name: 'One', color: 'blue', defaultCwd: null }
const W2: Workspace = { id: 'w2', name: 'Two', color: 'green', defaultCwd: null }

const record = (id: string, workspaceId: string, endedAt: number): PastSession => ({
  id,
  name: `session ${id}`,
  cwd: `/work/${id}`,
  workspaceId,
  tagIds: ['t1'],
  launchedAt: endedAt - 5,
  endedAt,
  transcriptPath: `/t/${id}.jsonl`
})

const OPENED = { ok: true, terminalId: 'term-9', workspaceId: 'w2', name: 'resumed' } as const

let server: ApiServer | null = null
afterEach(() => {
  server?.close()
  server = null
})

async function start(ctx: ApiContext, log?: (m: string) => void): Promise<string> {
  const s = await startTestServer(apiCommands, ctx, log !== undefined ? { log } : {})
  server = s.server
  return s.url
}

const json = (r: Reply): unknown => JSON.parse(r.text)

describe('GET /v1/past-sessions', () => {
  it('401 without a token', async () => {
    const url = await start(makeFakeContext().ctx)
    expect((await call(url, 'GET', '/v1/past-sessions', { token: null })).status).toBe(401)
  })

  it('lists every workspace newest end first, as the exact state-only record', async () => {
    const f = makeFakeContext({
      workspaces: [W1, W2],
      pastSessions: [record('a', 'w1', 10), record('b', 'w2', 30)]
    })
    const r = await call(await start(f.ctx), 'GET', '/v1/past-sessions')
    expect(r.status).toBe(200)
    expect(json(r)).toEqual([
      {
        id: 'b',
        sessionName: 'session b',
        projectPath: '/work/b',
        workspaceId: 'w2',
        tagIds: ['t1'],
        launchedAt: 25,
        endedAt: 30
      },
      {
        id: 'a',
        sessionName: 'session a',
        projectPath: '/work/a',
        workspaceId: 'w1',
        tagIds: ['t1'],
        launchedAt: 5,
        endedAt: 10
      }
    ])
  })

  it('?workspaceId narrows to that workspace', async () => {
    const f = makeFakeContext({
      workspaces: [W1, W2],
      pastSessions: [record('a', 'w1', 10), record('b', 'w2', 30), record('c', 'w1', 20)]
    })
    const r = await call(await start(f.ctx), 'GET', '/v1/past-sessions?workspaceId=w1')
    expect((json(r) as Array<{ id: string }>).map((x) => x.id)).toEqual(['c', 'a'])
  })

  it('a known workspace with none, and an empty store, are 200 []', async () => {
    const f = makeFakeContext({ workspaces: [W1, W2], pastSessions: [record('b', 'w2', 30)] })
    const url = await start(f.ctx)
    const narrowed = await call(url, 'GET', '/v1/past-sessions?workspaceId=w1')
    expect([narrowed.status, json(narrowed)]).toEqual([200, []])
    server?.close()
    const empty = await call(await start(makeFakeContext().ctx), 'GET', '/v1/past-sessions')
    expect([empty.status, json(empty)]).toEqual([200, []])
  })

  it('an unknown workspace is 404 workspace_not_found', async () => {
    const f = makeFakeContext({ workspaces: [W1] })
    const r = await call(await start(f.ctx), 'GET', '/v1/past-sessions?workspaceId=nope')
    expect([r.status, json(r)]).toEqual([404, { error: { code: 'workspace_not_found' } }])
  })

  it.each(['/v1/past-sessions?workspaceId=', '/v1/past-sessions?foo=1'])(
    '%s is 400 invalid_request',
    async (path) => {
      const r = await call(await start(makeFakeContext().ctx), 'GET', path)
      expect(r.status).toBe(400)
      expect((json(r) as { error: { code: string } }).error.code).toBe('invalid_request')
    }
  )

  it('answers without a window (no no_window gate)', async () => {
    const f = makeFakeContext({
      seam: null,
      workspaces: [W1],
      pastSessions: [record('a', 'w1', 1)]
    })
    const r = await call(await start(f.ctx), 'GET', '/v1/past-sessions')
    expect(r.status).toBe(200)
  })
})

describe('POST /v1/past-sessions/{id}/open', () => {
  it('401 without a token, and nothing opens', async () => {
    const f = makeFakeContext({ openOutcome: OPENED })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open', { token: null })
    expect(r.status).toBe(401)
    expect(f.openCalls).toEqual([])
  })

  it('201 with the record id as sessionId, the terminal and the workspace', async () => {
    const f = makeFakeContext({ openOutcome: OPENED })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect([r.status, json(r)]).toEqual([
      201,
      { sessionId: 'r1', terminalId: 'term-9', workspaceId: 'w2' }
    ])
    expect(f.openCalls).toEqual(['r1'])
  })

  it('an empty JSON body is accepted too', async () => {
    const f = makeFakeContext({ openOutcome: OPENED })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open', { body: '{}' })
    expect(r.status).toBe(201)
  })

  it('a caller-chosen body key or query key is 400 invalid_request and nothing opens', async () => {
    const f = makeFakeContext({ openOutcome: OPENED })
    const url = await start(f.ctx)
    const viaBody = await call(url, 'POST', '/v1/past-sessions/r1/open', {
      body: '{"cwd":"/etc"}'
    })
    const viaQuery = await call(url, 'POST', '/v1/past-sessions/r1/open?cwd=/etc')
    for (const r of [viaBody, viaQuery]) {
      expect([r.status, (json(r) as { error: { code: string } }).error.code]).toEqual([
        400,
        'invalid_request'
      ])
    }
    expect(f.openCalls).toEqual([])
  })

  it.each<[PastSessionOpenCode, number, string]>([
    ['not_found', 404, 'session_not_found'],
    ['folder_missing', 409, 'folder_missing'],
    ['already_open', 409, 'already_open'],
    ['transcript_missing', 409, 'transcript_missing'],
    ['session_running_elsewhere', 409, 'session_running_elsewhere']
  ])('a %s refusal answers %i %s', async (outcome, status, code) => {
    const f = makeFakeContext({ openOutcome: { ok: false, code: outcome } })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect([r.status, json(r)]).toEqual([status, { error: { code } }])
  })

  it('claude too old is 503 claude_version, hooks down is 503 hooks_unavailable; nothing opens', async () => {
    const old = makeFakeContext({ openOutcome: OPENED, claudeOk: false })
    const a = await call(await start(old.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect([a.status, json(a)]).toEqual([503, { error: { code: 'claude_version' } }])
    server?.close()
    const down = makeFakeContext({ openOutcome: OPENED, hooksListening: false })
    const b = await call(await start(down.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect([b.status, json(b)]).toEqual([503, { error: { code: 'hooks_unavailable' } }])
    expect([...old.openCalls, ...down.openCalls]).toEqual([])
  })

  it('a launch that finds the folder gone is 409 folder_missing', async () => {
    const f = makeFakeContext({ openOutcome: 'throw_folder_missing' })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect([r.status, json(r)]).toEqual([409, { error: { code: 'folder_missing' } }])
  })

  it('any other launch failure is 500 internal, with no error text', async () => {
    const f = makeFakeContext({ openOutcome: new Error('spawn_failed /secret/path') })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect([r.status, json(r)]).toEqual([500, { error: { code: 'internal' } }])
    expect(r.text).not.toContain('spawn_failed')
    expect(r.text).not.toContain('/secret/path')
  })

  it('opens without a window (no no_window gate)', async () => {
    const f = makeFakeContext({ seam: null, openOutcome: OPENED })
    const r = await call(await start(f.ctx), 'POST', '/v1/past-sessions/r1/open')
    expect(r.status).toBe(201)
  })

  it('logs the route id, never the record id', async () => {
    const log: string[] = []
    const f = makeFakeContext({ openOutcome: OPENED })
    const id = 'record-id-never-logged'
    await call(await start(f.ctx, (m) => log.push(m)), 'POST', `/v1/past-sessions/${id}/open`)
    expect(log.some((l) => l.includes('route=past.open'))).toBe(true)
    expect(log.join('\n')).not.toContain(id)
  })
})

describe('the shared Past session answer reaches the phone too', () => {
  it('every code the Open answer gives, for every gate state and outcome, is on the phone wire list', async () => {
    const outcomes = [
      OPENED,
      ...(
        [
          'not_found',
          'folder_missing',
          'already_open',
          'transcript_missing',
          'session_running_elsewhere'
        ] as const
      ).map((code) => ({ ok: false as const, code })),
      'throw_folder_missing' as const
    ]
    const codes = new Set<string>()
    for (const claudeOk of [true, false]) {
      for (const hooksListening of [true, false]) {
        for (const openOutcome of outcomes) {
          const f = makeFakeContext({ claudeOk, hooksListening, openOutcome })
          const r = openPastSessionForCaller(f.ctx, 'r1')
          codes.add(r.ok ? 'ok' : r.code)
        }
      }
    }
    codes.delete('ok')
    expect([...codes].sort()).toEqual(
      [
        'already_open',
        'claude_version',
        'folder_missing',
        'hooks_unavailable',
        'session_not_found',
        'session_running_elsewhere',
        'transcript_missing'
      ].sort()
    )
    for (const code of codes) expect(REMOTE_ERROR_CODES as readonly string[]).toContain(code)
  })
})

describe('the OpenAPI document', () => {
  const doc = buildOpenApiDocument(apiCommands, { port: 9281, version: 'test' }) as {
    paths: Record<
      string,
      Record<string, { responses: Record<string, unknown>; requestBody?: { required: boolean } }>
    >
    components: { schemas: Record<string, unknown> }
  }

  it('lists the error statuses of both routes', () => {
    expect(Object.keys(doc.paths['/v1/past-sessions']?.['get']?.responses ?? {}).sort()).toEqual([
      '200',
      '400',
      '401',
      '404'
    ])
    expect(
      Object.keys(doc.paths['/v1/past-sessions/{id}/open']?.['post']?.responses ?? {}).sort()
    ).toEqual(['201', '400', '401', '404', '409', '503'])
  })

  it('the reopen body is optional, and a create body stays required', () => {
    expect(doc.paths['/v1/past-sessions/{id}/open']?.['post']?.requestBody?.required).toBe(false)
    expect(doc.paths['/v1/sessions']?.['post']?.requestBody?.required).toBe(true)
  })

  it('publishes the past session record as the named ApiPastSession schema', () => {
    expect(doc.components.schemas['ApiPastSession']).toBeDefined()
    expect(JSON.stringify(doc.paths['/v1/past-sessions'])).toContain(
      '#/components/schemas/ApiPastSession'
    )
  })
})
