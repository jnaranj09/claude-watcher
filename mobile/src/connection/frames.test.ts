import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { encodePhoneFrame, parseMainFrame } from './frames'

describe('frames', () => {
  it('sets zod to jitless before the protocol schemas are built (Hermes has no `new Function`)', () => {
    expect(z.config().jitless).toBe(true)
  })

  it('parses a welcome and an alert from main', () => {
    const welcome = parseMainFrame(
      JSON.stringify({ type: 'welcome', ok: true, protocolVersion: 1, appVersion: '2' })
    )
    expect(welcome).toEqual({
      ok: true,
      frame: { type: 'welcome', ok: true, protocolVersion: 1, appVersion: '2' }
    })
    const alert = parseMainFrame(
      JSON.stringify({
        type: 'alert',
        terminalId: 't1',
        sessionId: 's1',
        kind: 'needs-you',
        title: 'api',
        body: 'Needs you'
      })
    )
    expect(alert.ok).toBe(true)
  })

  it('drops a frame with an unknown key, reporting the path and code but not the value', () => {
    const r = parseMainFrame(
      JSON.stringify({ type: 'terminal.output', terminalId: 't1', data: 'SECRET-BYTES', extra: 1 })
    )
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain('SECRET-BYTES')
    expect(r).toMatchObject({ ok: false, code: 'bad_frame' })
  })

  it('drops text that is not JSON without echoing it', () => {
    const r = parseMainFrame('{"data":"SECRET-BYTES"')
    expect(r).toEqual({ ok: false, code: 'bad_frame', path: '' })
  })

  it('a wrong field type is a bad_frame too (main frames are a union: the path may be empty)', () => {
    const r = parseMainFrame(
      JSON.stringify({ type: 'terminal.exit', terminalId: 't1', exitCode: 'x' })
    )
    expect(r).toMatchObject({ ok: false, code: 'bad_frame' })
  })

  it('encodes a checked phone frame, and refuses one main would drop', () => {
    expect(encodePhoneFrame({ type: 'view', terminalId: null, cols: 80, rows: 24 })).toBe(
      '{"type":"view","terminalId":null,"cols":80,"rows":24}'
    )
    expect(() => encodePhoneFrame({ type: 'view', terminalId: 't', cols: 1, rows: 24 })).toThrow()
  })
})
