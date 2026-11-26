// A code only the remote commands answer must never reach the HTTP wire: no HTTP command returns
// one, but a stray one is logged by code and answered 500 `internal`, whatever status it carried.
import { afterEach, describe, expect, it } from 'vitest'
import { EmptySchema } from '../../shared/schemas/api'
import { defineCommand } from './registry'
import { call, makeFakeContext, startTestServer } from './testSupport'
import type { ApiServer } from './apiServer'

let server: ApiServer | null = null
afterEach(() => server?.close())

describe('a remote-only code on an HTTP command', () => {
  it('is logged as remote_code_on_http and answered 500 internal', async () => {
    const stray = defineCommand({
      id: 'x.stray',
      method: 'GET',
      path: '/v1/stray',
      summary: 'stray',
      params: EmptySchema,
      query: EmptySchema,
      body: null,
      output: EmptySchema,
      successStatus: 200,
      errorStatuses: [404],
      async handler() {
        return { ok: false, status: 404, code: 'unknown_terminal' }
      }
    })
    const logs: string[] = []
    const started = await startTestServer([stray], makeFakeContext().ctx, {
      log: (m) => logs.push(m)
    })
    server = started.server
    const r = await call(started.url, 'GET', '/v1/stray')
    expect(r.status).toBe(500)
    expect(JSON.parse(r.text)).toEqual({ error: { code: 'internal' } })
    expect(logs.some((l) => l.includes('code=remote_code_on_http'))).toBe(true)
  })
})
