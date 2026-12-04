import { describe, expect, it, vi } from 'vitest'
import { completePairing } from './pairFlow'

const ok = { ok: true as const, token: 'tok', url: 'ws://h:1/v1/remote' }

describe('completePairing', () => {
  it('claims the code, stores the pairing and returns it', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const result = await completePairing('qr', {
      deviceName: 'Pixel',
      pair: vi.fn().mockResolvedValue(ok),
      save
    })
    expect(result).toEqual({ ok: true, url: ok.url, token: 'tok' })
    expect(save).toHaveBeenCalledWith({ url: ok.url, token: 'tok' })
  })

  it('shows the pairing failure line and stores nothing', async () => {
    const save = vi.fn()
    const result = await completePairing('qr', {
      deviceName: 'Pixel',
      pair: vi.fn().mockResolvedValue({ ok: false, code: 'pair_code_invalid' }),
      save
    })
    expect(result).toEqual({
      ok: false,
      message: 'The code expired or was used. Choose Pair a phone again on the desktop.'
    })
    expect(save).not.toHaveBeenCalled()
  })

  it('shows a failure when the token cannot be stored, and never echoes the token', async () => {
    const result = await completePairing('qr', {
      deviceName: 'Pixel',
      pair: vi.fn().mockResolvedValue(ok),
      save: vi.fn().mockRejectedValue(new Error('keystore says tok'))
    })
    expect(result).toEqual({ ok: false, message: 'Could not do that. Try again.' })
  })
})
