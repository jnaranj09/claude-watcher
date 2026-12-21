// Invariants of reopening an archived card from the local API (spec 2026-12-21 "Invariants"):
// I1 a refused request opens nothing; I2 the HTTP `past.open` and the phone's `past.open` give one
// answer for every gate state and Open outcome; I3 a success names the record id, the outcome's
// terminal and workspace; I4 a listed record is the record's state field for field, and nothing
// else; I5 the list is the store's list, narrowed and newest end first. To be LOCKED: the owner adds
// its line to `docs/agent/invariants.lock` (the hook lets only the owner edit it). A builder never
// edits this file; changing an invariant is the owner's act.
import { afterEach, describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { PastSession } from '../../shared/schemas/pastSession'
import type { Workspace } from '../../shared/schemas/workspace'
import type { PastSessionOpenOutcome } from '../pty/pastSessionOpen'
import type { ApiContext } from './registry'
import { call, makeFakeContext, startTestServer } from './testSupport'
import { pastSessionsListCommand } from './commands/pastSessionsList'
import { pastSessionsOpenCommand } from './commands/pastSessionsOpen'
import { startTestRemote } from '../remote/test/testRemote'

type Outcome = PastSessionOpenOutcome | 'throw_folder_missing' | Error

const WORKSPACES: Workspace[] = ['w1', 'w2', 'w3'].map((id) => ({
  id,
  name: id,
  color: 'blue',
  defaultCwd: null
}))

const noInput = (id: string): { params: { id: string }; query: object; body: object } => ({
  params: { id },
  query: {},
  body: {}
})

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  fc.record({
    ok: fc.constant(true as const),
    terminalId: fc.string({ minLength: 1, maxLength: 12 }),
    workspaceId: fc.constantFrom('w1', 'w2'),
    name: fc.constant('n')
  }),
  fc
    .constantFrom(
      'not_found',
      'folder_missing',
      'already_open',
      'transcript_missing',
      'session_running_elsewhere'
    )
    .map((code): Outcome => ({ ok: false, code })),
  fc.constant<Outcome>('throw_folder_missing'),
  fc.constant<Outcome>(new Error('spawn_failed'))
)

/** A record with distinct name and folder, and distinct launch and end times. */
const recordArb: fc.Arbitrary<PastSession> = fc
  .record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 20 }).map((s) => `name ${s.trim() || 'x'}`),
    cwd: fc.string({ minLength: 1, maxLength: 20 }).map((s) => `/work/${s}`),
    workspaceId: fc.constantFrom('w1', 'w2', 'w3'),
    tagIds: fc.array(fc.constantFrom('t1', 't2', 't3'), { maxLength: 3 }),
    launchedAt: fc.integer({ min: 0, max: 1_000_000 }),
    gap: fc.integer({ min: 1, max: 1_000_000 }),
    transcriptPath: fc.option(fc.constant('/t/x.jsonl'), { nil: undefined }),
    live: fc.option(fc.constant(true as const), { nil: undefined })
  })
  .map(({ gap, transcriptPath, live, ...r }) => ({
    ...r,
    endedAt: r.launchedAt + gap,
    ...(transcriptPath !== undefined ? { transcriptPath } : {}),
    ...(live !== undefined ? { live } : {})
  }))

const uniqueRecords = fc.uniqueArray(recordArb, { selector: (r) => r.id, maxLength: 8 })

let stops: Array<() => void> = []
afterEach(() => {
  for (const s of stops) s()
  stops = []
})

/** The HTTP door's status and code (or the success body) for one context. */
async function httpAnswer(ctx: ApiContext, id: string): Promise<unknown> {
  const { server, url } = await startTestServer([pastSessionsOpenCommand], ctx)
  try {
    const r = await call(url, 'POST', `/v1/past-sessions/${encodeURIComponent(id)}/open`, {
      body: '{}'
    })
    const json = JSON.parse(r.text) as {
      error?: { code: string }
      terminalId?: string
    }
    return json.error !== undefined
      ? { status: r.status, code: json.error.code }
      : { status: r.status, terminalId: json.terminalId }
  } finally {
    server.close()
  }
}

/** The phone door's status and code (or the success terminal) for one context. */
async function phoneAnswer(ctx: ApiContext, id: string): Promise<unknown> {
  const rig = await startTestRemote({ context: ctx })
  try {
    const r = (await rig.rpc('past.open', { body: { id } })) as {
      ok: boolean
      status?: number
      code?: string
      output?: { terminalId: string }
    }
    return r.ok
      ? { status: 201, terminalId: r.output?.terminalId }
      : { status: r.status, code: r.code }
  } finally {
    rig.stop()
  }
}

describe('I1: a refused request opens nothing', () => {
  it('with the version gate or the hook gate false, open is never called and the answer is that 503', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        outcomeArb,
        async (claudeOk, hooksListening, outcome) => {
          fc.pre(!claudeOk || !hooksListening)
          const f = makeFakeContext({ claudeOk, hooksListening, openOutcome: outcome })
          const r = await pastSessionsOpenCommand.handler!(f.ctx, noInput('r1'))
          expect(r).toEqual({
            ok: false,
            status: 503,
            code: claudeOk ? 'hooks_unavailable' : 'claude_version'
          })
          expect(f.openCalls).toEqual([])
        }
      )
    )
  })
})

describe('I2: one answer for both doors', () => {
  it('the HTTP and the phone past.open answer the same status and code, and the same terminal', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        outcomeArb,
        async (claudeOk, hooksListening, outcome) => {
          const seed = { claudeOk, hooksListening, openOutcome: outcome }
          const http = await httpAnswer(makeFakeContext(seed).ctx, 'r1')
          const phone = await phoneAnswer(makeFakeContext(seed).ctx, 'r1')
          expect(http).toEqual(phone)
        }
      ),
      { numRuns: 25 }
    )
  })
})

describe('I3: a success names the record and the outcome', () => {
  it('201 with sessionId = the path id, and the outcome terminal and workspace', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 40 }),
        fc.string({ minLength: 1, maxLength: 12 }),
        fc.constantFrom('w1', 'w2'),
        async (id, terminalId, workspaceId) => {
          const f = makeFakeContext({
            openOutcome: { ok: true, terminalId, workspaceId, name: 'n' }
          })
          const r = await pastSessionsOpenCommand.handler!(f.ctx, noInput(id))
          expect(r).toEqual({
            ok: true,
            status: 201,
            body: { sessionId: id, terminalId, workspaceId }
          })
          expect(f.openCalls).toEqual([id])
        }
      )
    )
  })
})

describe('I4: a listed record is the record state, field for field', () => {
  it('each item deep-equals the projection and carries nothing else', async () => {
    await fc.assert(
      fc.asyncProperty(uniqueRecords, async (records) => {
        const f = makeFakeContext({ workspaces: WORKSPACES, pastSessions: records })
        const r = await pastSessionsListCommand.handler!(f.ctx, {
          params: {},
          query: {},
          body: undefined
        })
        if (!r.ok) throw new Error('list refused')
        const byId = new Map(records.map((x) => [x.id, x]))
        for (const item of r.body as Array<{ id: string }>) {
          const rec = byId.get(item.id)
          expect(rec).toBeDefined()
          expect(item).toEqual({
            id: rec!.id,
            sessionName: rec!.name,
            projectPath: rec!.cwd,
            workspaceId: rec!.workspaceId,
            tagIds: rec!.tagIds,
            launchedAt: rec!.launchedAt,
            endedAt: rec!.endedAt
          })
        }
      })
    )
  })
})

describe('I5: the list is the store list, narrowed and newest end first', () => {
  it('output ids equal the store list filtered by the asked workspace, sorted by endedAt descending', async () => {
    await fc.assert(
      fc.asyncProperty(
        uniqueRecords,
        fc.option(fc.constantFrom('w1', 'w2', 'w3'), { nil: undefined }),
        async (records, workspaceId) => {
          const f = makeFakeContext({ workspaces: WORKSPACES, pastSessions: records })
          const r = await pastSessionsListCommand.handler!(f.ctx, {
            params: {},
            query: workspaceId === undefined ? {} : { workspaceId },
            body: undefined
          })
          if (!r.ok) throw new Error('list refused')
          const ids = (r.body as Array<{ id: string; endedAt: number }>).map((x) => x.id)
          const expected = records
            .filter((x) => workspaceId === undefined || x.workspaceId === workspaceId)
            .map((x) => x.id)
          expect([...ids].sort()).toEqual([...expected].sort())
          const ends = (r.body as Array<{ endedAt: number }>).map((x) => x.endedAt)
          expect(ends).toEqual([...ends].sort((a, b) => b - a))
        }
      )
    )
  })
})
