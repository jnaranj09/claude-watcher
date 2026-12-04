// The `send_to_phone` tool (spec 2026-11-27 file transfer §2): what claude is listed, how its
// path is resolved (relative against the session's own folder, main's record), and how each
// answer of the offer store reaches claude as a code it can read.
import { resolve } from 'node:path'
import { describe, expect, it, vi, type Mock } from 'vitest'
import type { McpTools } from '../mcp/mcpEndpoint'
import { FILE_MAX_BYTES, type FileOffer } from '../../shared/remote/files'
import { FILES_TOOLS, createFilesTools } from './filesTools'
import type { OfferStore } from './types'

const SEND_TO_PHONE = 'send_to_phone'
const OFFERED_TO_PHONE = 'Offered to the phone.'

type OfferResult = ReturnType<OfferStore['offer']>
type OfferCode = Extract<OfferResult, { ok: false }>['code']

const grant = { sessionId: 's1' }
const OFFER: FileOffer = {
  id: 'a'.repeat(32),
  terminalId: 't1',
  name: 'out.png',
  size: 3,
  offeredAt: 0,
  state: 'open'
}

function tools(overrides: {
  offer?: (sessionId: string, terminalId: string, path: string) => OfferResult
  folder?: string | null
  terminal?: string | null
  paired?: boolean
}): { t: McpTools<{ sessionId: string }>; offer: Mock<OfferStore['offer']> } {
  const offer = vi.fn<OfferStore['offer']>(
    overrides.offer ?? ((): OfferResult => ({ ok: true, offer: OFFER }))
  )
  const t = createFilesTools({
    offers: { offer },
    folderOf: () => (overrides.folder === undefined ? '/work/acme' : overrides.folder),
    terminalIdFor: () => (overrides.terminal === undefined ? 't1' : overrides.terminal),
    phonePaired: () => overrides.paired ?? true
  })
  return { t, offer }
}

describe('send_to_phone', () => {
  it('lists one tool, taking one string path and nothing else', () => {
    expect(FILES_TOOLS).toEqual(['send_to_phone'])
    const listed = tools({}).t.list(grant)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.name).toBe(SEND_TO_PHONE)
    expect(listed[0]?.inputSchema).toEqual({
      type: 'object',
      properties: { path: expect.objectContaining({ type: 'string' }) },
      required: ['path'],
      additionalProperties: false
    })
  })

  it('tells claude the size cap, read from the one owner of it', () => {
    const [def] = tools({}).t.list(grant)
    expect(def?.description).toContain(`At most ${FILE_MAX_BYTES / (1024 * 1024)} MB.`)
    expect(def?.description).toContain('At most 50 MB.')
  })

  it('a success answers the fixed text, offered for the session and its terminal', () => {
    const { t, offer } = tools({})
    expect(t.call(SEND_TO_PHONE, { path: '/tmp/out.png' }, grant)).toEqual({
      kind: 'result',
      text: OFFERED_TO_PHONE,
      isError: false
    })
    expect(offer).toHaveBeenCalledWith('s1', 't1', '/tmp/out.png')
  })

  it('a relative path resolves against the session folder', () => {
    const { t, offer } = tools({ folder: '/work/acme' })
    t.call(SEND_TO_PHONE, { path: 'out/x.png' }, grant)
    t.call(SEND_TO_PHONE, { path: './y.png' }, grant)
    t.call(SEND_TO_PHONE, { path: '../z.png' }, grant)
    expect(offer.mock.calls.map((c) => c[2])).toEqual([
      resolve('/work/acme', 'out/x.png'),
      resolve('/work/acme', 'y.png'),
      resolve('/work', 'z.png')
    ])
  })

  it('reads the folder, the terminal and the pairing when it is called, not when it is built', () => {
    let folder = '/a'
    let paired = false
    const offer = vi.fn((): OfferResult => ({ ok: true, offer: OFFER }))
    const t = createFilesTools({
      offers: { offer },
      folderOf: () => folder,
      terminalIdFor: () => 't9',
      phonePaired: () => paired
    })
    folder = '/b'
    paired = true
    t.call(SEND_TO_PHONE, { path: 'f' }, grant)
    expect(offer).toHaveBeenCalledWith('s1', 't9', resolve('/b', 'f'))
  })

  it('with no phone paired answers no_phone and offers nothing', () => {
    const { t, offer } = tools({ paired: false })
    expect(t.call(SEND_TO_PHONE, { path: '/tmp/x' }, grant)).toEqual({
      kind: 'result',
      text: 'no_phone',
      isError: true,
      code: 'no_phone'
    })
    expect(offer).not.toHaveBeenCalled()
  })

  it('each code of the offer store becomes an error result naming it', () => {
    // Every code, or the type check fails: a new code of the offer store must be added here.
    const every = {
      not_found: true,
      not_a_file: true,
      too_large: true,
      offer_limit: true,
      not_allowed: true
    } satisfies Record<OfferCode, true>
    const codes = Object.keys(every) as OfferCode[]
    for (const code of codes) {
      const { t } = tools({ offer: () => ({ ok: false, code }) })
      expect(
        t.call(SEND_TO_PHONE, { path: '/home/me/.config/claude-watcher/token' }, grant)
      ).toEqual({ kind: 'result', text: code, isError: true, code })
    }
  })

  it('a session main no longer knows (no folder, no terminal) offers nothing', () => {
    for (const lost of [{ terminal: null }, { folder: null }]) {
      const { t, offer } = tools(lost)
      const out = t.call(SEND_TO_PHONE, { path: 'x' }, grant)
      expect(out).toEqual({
        kind: 'result',
        text: 'not_found',
        isError: true,
        code: 'session_not_found'
      })
      expect(offer).not.toHaveBeenCalled()
    }
  })

  it('arguments that are not one non-empty string path are invalid params', () => {
    const { t, offer } = tools({})
    for (const args of [
      { path: 5 },
      { path: '' },
      { path: '/x', extra: 1 },
      {},
      null,
      undefined,
      { path: 'x'.repeat(4097) }
    ]) {
      expect(t.call(SEND_TO_PHONE, args, grant)).toEqual({ kind: 'invalid_params' })
    }
    expect(offer).not.toHaveBeenCalled()
  })

  it('an unknown tool name is invalid params', () => {
    const { t, offer } = tools({})
    expect(t.call('mark_task_done', { path: '/x' }, grant)).toEqual({ kind: 'invalid_params' })
    expect(offer).not.toHaveBeenCalled()
  })
})
