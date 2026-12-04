// `past.open` (spec 2026-12-01 phone past sessions) over the real remote server: the phone sends a
// record id only; main gates (claude version, hooks), then runs the desktop's own Open decision.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'
import type { PastSessionOpenCode } from '../../pty/pastSessionOpen'

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const OPENED = { ok: true, terminalId: 'term-9', workspaceId: 'w2', name: 'resumed' } as const

describe('past.open', () => {
  it('opens and answers the terminal id', async () => {
    const f = makeFakeContext({ openOutcome: OPENED })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: true, output: { terminalId: 'term-9' } })
    expect(f.openCalls).toEqual(['r1'])
  })

  it.each<[PastSessionOpenCode, number, string]>([
    ['folder_missing', 409, 'folder_missing'],
    ['already_open', 409, 'already_open'],
    ['transcript_missing', 409, 'transcript_missing'],
    ['session_running_elsewhere', 409, 'session_running_elsewhere'],
    ['not_found', 404, 'session_not_found']
  ])('a %s refusal answers %i %s', async (outcome, status, code) => {
    const f = makeFakeContext({ openOutcome: { ok: false, code: outcome } })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: false, status, code })
  })

  it('claude too old is claude_version and nothing opens', async () => {
    const f = makeFakeContext({ openOutcome: OPENED, claudeOk: false })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: false, status: 503, code: 'claude_version' })
    expect(f.openCalls).toEqual([])
  })

  it('hooks down is hooks_unavailable and nothing opens', async () => {
    const f = makeFakeContext({ openOutcome: OPENED, hooksListening: false })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: false, status: 503, code: 'hooks_unavailable' })
    expect(f.openCalls).toEqual([])
  })

  it('claude too old and hooks down both is claude_version (the version gate runs first)', async () => {
    const f = makeFakeContext({ openOutcome: OPENED, claudeOk: false, hooksListening: false })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: false, status: 503, code: 'claude_version' })
    expect(f.openCalls).toEqual([])
  })

  it('a launch that finds the folder gone is folder_missing', async () => {
    const f = makeFakeContext({ openOutcome: 'throw_folder_missing' })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: false, status: 409, code: 'folder_missing' })
  })

  it('any other launch failure is a 500 internal, not folder_missing', async () => {
    const f = makeFakeContext({ openOutcome: new Error('spawn_failed') })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1' } })
    expect(r).toMatchObject({ ok: false, status: 500, code: 'internal' })
  })

  it('a body with an extra key is invalid_request and nothing opens', async () => {
    const f = makeFakeContext({ openOutcome: OPENED })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('past.open', { body: { id: 'r1', cwd: '/etc' } })
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
    expect(f.openCalls).toEqual([])
  })
})
