// The snapshot builder: the board half passes the same gate and enricher as the live deltas, the
// terminal half lists only live terminals main spawned.
import { describe, expect, it, vi } from 'vitest'
import { buildWatchSnapshot } from './watchSnapshot'
import type { Session } from '../../shared/schemas/session'

const session = (id: string, over: Partial<Session> = {}): Session =>
  ({
    id,
    sessionName: `s-${id}`,
    projectPath: '/p',
    status: 'Working',
    pid: 7,
    workspaceId: 'w1',
    tagIds: [],
    ...over
  }) as Session

const tracker = {
  columnOf: (id: string) => (id === 'nocol' ? undefined : ('working' as const)),
  enteredColumnAt: () => 5
} as never

describe('buildWatchSnapshot', () => {
  it('lists launched cards only, enriched, without the type tag', () => {
    const snap = buildWatchSnapshot({
      sessions: [session('a'), session('ext')],
      tracker,
      isLaunched: (id) => id === 'a',
      terminals: new Map(),
      isLive: () => true,
      sessionIdFor: () => null
    })
    expect(snap?.sessions).toHaveLength(1)
    expect(snap?.sessions[0]).toMatchObject({ id: 'a', column: 'working', workspaceId: 'w1' })
    expect(snap?.sessions[0]).not.toHaveProperty('type')
  })

  it('drops one half-formed card, keeps the rest (never-crash)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const snap = buildWatchSnapshot({
      sessions: [session('nocol'), session('a')],
      tracker,
      isLaunched: () => true,
      terminals: new Map(),
      isLive: () => true,
      sessionIdFor: () => null
    })
    expect(snap?.sessions.map((s) => s.id)).toEqual(['a'])
  })

  it('lists only live terminals, each with its session binding', () => {
    const snap = buildWatchSnapshot({
      sessions: [],
      tracker,
      isLaunched: () => true,
      terminals: new Map([
        ['t1', { label: 'web', workspaceId: 'w1' }],
        ['t2', { label: 'dead', workspaceId: 'w1' }],
        ['t3', { label: 'api', workspaceId: 'w2' }]
      ]),
      isLive: (id) => id !== 't2',
      sessionIdFor: (id) => (id === 't1' ? 's1' : null)
    })
    expect(snap?.terminals).toEqual([
      { terminalId: 't1', sessionId: 's1', label: 'web', workspaceId: 'w1' },
      { terminalId: 't3', sessionId: null, label: 'api', workspaceId: 'w2' }
    ])
  })

  it('returns null, logging path and code only, when the payload fails its schema', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const snap = buildWatchSnapshot({
      sessions: [],
      tracker,
      isLaunched: () => true,
      terminals: new Map([['t1', { label: '', workspaceId: 'w1' }]]),
      isLive: () => true,
      sessionIdFor: () => null
    })
    expect(snap).toBeNull()
    expect(String(err.mock.calls[0]?.[0])).toContain('path=terminals.0.label')
  })
})
