import { describe, expect, it, vi } from 'vitest'
import { pair, parseQr, socketUrl } from './pairing'

const qr = JSON.stringify({ v: 1, host: '100.64.0.7', port: 9283, code: 'abc' })

describe('pairing', () => {
  it('parses the desktop QR payload and refuses anything else', () => {
    expect(parseQr(qr)).toEqual({ v: 1, host: '100.64.0.7', port: 9283, code: 'abc' })
    expect(parseQr('not json')).toBeNull()
    expect(parseQr(JSON.stringify({ v: 2, host: 'h', port: 1, code: 'c' }))).toBeNull()
    expect(parseQr(JSON.stringify({ v: 1, host: 'h', port: 1, code: 'c', extra: 1 }))).toBeNull()
  })

  it('builds the cleartext socket URL (Tailscale encrypts the hop)', () => {
    expect(socketUrl('100.64.0.7', 9283)).toBe('ws://100.64.0.7:9283/v1/remote')
  })

  it('POSTs the code and device name, and returns the token and socket URL', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ token: 'T0K' }), { status: 200 })
    )
    const r = await pair(qr, { fetch: fetchMock as unknown as typeof fetch, deviceName: 'POCO' })
    expect(r).toEqual({ ok: true, token: 'T0K', url: 'ws://100.64.0.7:9283/v1/remote' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://100.64.0.7:9283/v1/remote/pair')
    expect(JSON.parse(String(init.body))).toEqual({ code: 'abc', deviceName: 'POCO' })
  })

  it('maps 401 to pair_code_invalid, other statuses to refused, a throw to no_answer', async () => {
    const answer = (status: number) => ({
      fetch: (async () => new Response('{}', { status })) as unknown as typeof fetch,
      deviceName: 'p'
    })
    expect(await pair(qr, answer(401))).toEqual({ ok: false, code: 'pair_code_invalid' })
    expect(await pair(qr, answer(403))).toEqual({ ok: false, code: 'refused' })
    expect(await pair(qr, answer(200))).toEqual({ ok: false, code: 'refused' }) // no token in body
    const down = {
      fetch: (async () => {
        throw new Error('x')
      }) as unknown as typeof fetch,
      deviceName: 'p'
    }
    expect(await pair(qr, down)).toEqual({ ok: false, code: 'no_answer' })
    expect(await pair('junk', down)).toEqual({ ok: false, code: 'invalid_qr' })
  })
})
