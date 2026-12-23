import { describe, expect, it } from 'vitest'
import {
  MainFrameSchema,
  PhoneFrameSchema,
  PROTOCOL_VERSION,
  REMOTE_ERROR_CODES,
  RemoteDeltaSchema,
  RemoteSessionSchema
} from './protocol'

const SESSION = {
  id: 's1',
  sessionName: 'billing',
  projectPath: '/work/api',
  status: 'NeedsPermission',
  column: 'needs-you',
  enteredColumnAt: 5,
  pid: 7,
  workspaceId: 'default',
  tagIds: [],
  pendingToolName: 'Bash',
  pendingToolDetail: 'rm -rf build',
  terminalId: 't1'
}

describe('protocol: phone frames', () => {
  it('the version is 10', () => expect(PROTOCOL_VERSION).toBe(10))

  it.each([
    { type: 'hello', protocolVersion: 1, appVersion: '0.1.0' },
    { type: 'view', terminalId: 't1', cols: 50, rows: 20 },
    { type: 'view', terminalId: null, cols: 50, rows: 20 },
    { type: 'input', terminalId: 't1', data: '\x1b' },
    { type: 'rpc', id: 'a1', command: 'sessions.list', input: {} },
    { type: 'rpc', id: 'a2', command: 'sessions.archive', input: { body: { terminalId: 't1' } } }
  ])('accepts %j', (frame) => {
    expect(PhoneFrameSchema.safeParse(frame).success).toBe(true)
  })

  it.each([
    ['an unknown type', { type: 'ping' }],
    ['a JSON pong (keepalive is WebSocket control frames)', { type: 'pong' }],
    ['an extra key (strict)', { type: 'hello', protocolVersion: 1, appVersion: 'x', extra: 1 }],
    ['a view with no size', { type: 'view', terminalId: 't1' }],
    ['a view past the size bounds', { type: 'view', terminalId: 't1', cols: 5000, rows: 20 }],
    ['an input with no data', { type: 'input', terminalId: 't1' }],
    ['an rpc with an unknown input key', { type: 'rpc', id: 'a', command: 'x', input: { x: 1 } }],
    ['an empty terminal id', { type: 'input', terminalId: '', data: 'a' }]
  ])('refuses %s', (_name, frame) => {
    expect(PhoneFrameSchema.safeParse(frame).success).toBe(false)
  })
})

describe('protocol: main frames', () => {
  it.each([
    { type: 'welcome', ok: true, protocolVersion: 1, appVersion: '2.4.0' },
    { type: 'welcome', ok: false, code: 'version_mismatch' },
    { type: 'state.snapshot', sessions: [SESSION] },
    { type: 'state.delta', delta: { type: 'session.updated', ...SESSION } },
    {
      type: 'state.delta',
      delta: { type: 'session.removed', id: 's1', sessionName: 'b', projectPath: '/w' }
    },
    { type: 'terminal.snapshot', terminalId: 't1', data: 'x' },
    { type: 'terminal.output', terminalId: 't1', data: 'x' },
    { type: 'terminal.exit', terminalId: 't1', exitCode: 0 },
    { type: 'terminal.sizeOwner', terminalId: 't1', owner: 'phone', cols: 50, rows: 20 },
    { type: 'rpc.result', id: 'a', ok: true, output: { x: 1 } },
    {
      type: 'rpc.result',
      id: 'a',
      ok: false,
      status: 400,
      code: 'invalid_request',
      path: 'body.name'
    },
    {
      type: 'alert',
      terminalId: 't1',
      sessionId: 's1',
      kind: 'needs-you',
      title: 'billing',
      body: 'Needs you'
    },
    { type: 'error', code: 'bad_frame', path: 'type' }
  ])('accepts %j', (frame) => {
    expect(MainFrameSchema.safeParse(frame).success).toBe(true)
  })

  it('refuses a code that is not in REMOTE_ERROR_CODES', () => {
    expect(MainFrameSchema.safeParse({ type: 'error', code: 'nope' }).success).toBe(false)
  })

  it('lists the spec codes', () => {
    for (const code of [
      'bad_frame',
      'version_mismatch',
      'unknown_terminal',
      'not_viewing',
      'unknown_command',
      'rpc_timeout',
      'folder_not_recent',
      'not_dead'
    ]) {
      expect(REMOTE_ERROR_CODES).toContain(code)
    }
  })
})

describe('protocol: the board', () => {
  it('a remote session carries pendingToolDetail and the terminalId', () => {
    const r = RemoteSessionSchema.parse(SESSION)
    expect(r.pendingToolDetail).toBe('rm -rf build')
    expect(r.terminalId).toBe('t1')
  })
  it('a session with no terminalId is refused', () => {
    const { terminalId: _t, ...rest } = SESSION
    void _t
    expect(RemoteSessionSchema.safeParse(rest).success).toBe(false)
  })
  it('a field the board never shows (firstPrompt) is refused (strict)', () => {
    expect(RemoteSessionSchema.safeParse({ ...SESSION, firstPrompt: 'x' }).success).toBe(false)
  })
  it('an updated delta needs its terminalId, a removal needs none', () => {
    const { terminalId: _t, ...rest } = SESSION
    void _t
    expect(RemoteDeltaSchema.safeParse({ type: 'session.updated', ...rest }).success).toBe(false)
    expect(
      RemoteDeltaSchema.safeParse({
        type: 'session.removed',
        id: 's',
        sessionName: '',
        projectPath: ''
      }).success
    ).toBe(true)
  })
})

describe('protocol: files.offers frame', () => {
  it('accepts the offer list, empty or not', () => {
    expect(MainFrameSchema.safeParse({ type: 'files.offers', offers: [] }).success).toBe(true)
    expect(
      MainFrameSchema.safeParse({
        type: 'files.offers',
        offers: [
          {
            id: 'b'.repeat(32),
            terminalId: 't1',
            name: 'a.txt',
            size: 1,
            offeredAt: 1,
            state: 'open'
          }
        ]
      }).success
    ).toBe(true)
  })

  it('refuses an extra key and more than 500 offers', () => {
    expect(MainFrameSchema.safeParse({ type: 'files.offers', offers: [], extra: 1 }).success).toBe(
      false
    )
    const offer = {
      id: 'b'.repeat(32),
      terminalId: 't1',
      name: 'a',
      size: 1,
      offeredAt: 1,
      state: 'open'
    }
    expect(
      MainFrameSchema.safeParse({
        type: 'files.offers',
        offers: Array.from({ length: 501 }, () => offer)
      }).success
    ).toBe(false)
  })
})
