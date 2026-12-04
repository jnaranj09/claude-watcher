// The generic listener lifecycle (the state machine createApiLifecycle and the remote server's
// lifecycle share). apiLifecycle.test.ts pins the API adapter; these pin the machine itself with a
// non-port config, so the remote adapter's `{host, port}` key is covered.
import { describe, it, expect } from 'vitest'
import { createListenerLifecycle, type ListenerState } from './listenerLifecycle'

interface Cfg {
  host: string
  port: number
}

function harness(
  startImpl?: (
    cfg: Cfg,
    onListening: (p: number) => void,
    onError: (e: string) => void
  ) => {
    close(): void
  }
): {
  lc: ReturnType<typeof createListenerLifecycle<Cfg>>
  starts: Cfg[]
  closes: Cfg[]
  logs: string[]
  states: ListenerState[]
} {
  const starts: Cfg[] = []
  const closes: Cfg[] = []
  const logs: string[] = []
  const states: ListenerState[] = []
  const impl =
    startImpl ??
    ((cfg, onListening): { close(): void } => {
      onListening(cfg.port)
      return { close: () => void closes.push(cfg) }
    })
  const lc = createListenerLifecycle<Cfg>({
    tag: 'remote',
    same: (a, b) => a.host === b.host && a.port === b.port,
    start: (cfg, onListening, onError) => {
      starts.push(cfg)
      return impl(cfg, onListening, onError)
    },
    log: (m) => void logs.push(m),
    onState: (s) => void states.push(s)
  })
  return { lc, starts, closes, logs, states }
}

describe('createListenerLifecycle', () => {
  it('starts once for a config and does nothing for the same config again', () => {
    const h = harness()
    h.lc.apply({ host: '100.64.0.1', port: 9283 })
    h.lc.apply({ host: '100.64.0.1', port: 9283 })
    expect(h.starts).toHaveLength(1)
    expect(h.lc.port()).toBe(9283)
    expect(h.states).toEqual(['starting', 'listening'])
    expect(h.logs).toContain('[claude-watcher][remote] code=listening port=9283')
  })

  it('restarts when the host changes, even with the same port', () => {
    const h = harness()
    h.lc.apply({ host: '100.64.0.1', port: 9283 })
    h.lc.apply({ host: '100.64.0.2', port: 9283 })
    expect(h.starts.map((c) => c.host)).toEqual(['100.64.0.1', '100.64.0.2'])
    expect(h.closes.map((c) => c.host)).toEqual(['100.64.0.1'])
  })

  it('null stops the listener and reports off', () => {
    const h = harness()
    h.lc.apply({ host: '100.64.0.1', port: 9283 })
    h.lc.apply(null)
    expect(h.closes).toHaveLength(1)
    expect(h.lc.port()).toBeNull()
    expect(h.states.at(-1)).toBe('off')
  })

  it('a bind error maps EADDRINUSE to port_in_use, anything else to failed, and the next apply retries', () => {
    const fail: { call: (e: string) => void } = { call: () => {} }
    const h = harness((_cfg, _l, onError) => {
      fail.call = onError
      return { close: () => {} }
    })
    h.lc.apply({ host: 'h', port: 1 })
    fail.call('EADDRINUSE')
    expect(h.states.at(-1)).toBe('port_in_use')
    h.lc.apply({ host: 'h', port: 1 })
    expect(h.starts).toHaveLength(2)
    fail.call('EACCES')
    expect(h.states.at(-1)).toBe('failed')
  })

  it('a start that throws is contained, logged by code and reported failed', () => {
    const h = harness(() => {
      throw new Error('secret detail')
    })
    h.lc.apply({ host: 'h', port: 1 })
    expect(h.states.at(-1)).toBe('failed')
    expect(h.logs.join('\n')).toContain('[claude-watcher][remote] code=listen_failed')
    expect(h.logs.join('\n')).not.toContain('secret detail')
  })
})
