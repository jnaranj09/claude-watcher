// Settings → Phone (spec 2026-11-25 §5, §6): the Phone access switch, main's health line, Pair a
// phone with the QR code and its countdown, the paired device and Revoke → Confirm revoke. jsdom
// `unit` project; the real panel against a stubbed window.remote.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsPanel } from './Settings'
import { flush, renderTracked, unmountRendered } from '../../test/renderComponent'
import { stubSettings } from '../../test/settingsBridge'
import { resetSettingsPanel, stubThemes } from '../../test/settingsPanelHarness'
import { dialogToast } from '../../test/toasts'
import { STORE_WRITE_FAILED_COPY } from '../../lib/storageHealthCopy'
import type { RemotePairStartResult, RemoteState } from '../../../../shared/schemas/remote'

interface Rig {
  push: (state: RemoteState) => void
  setEnabled: ReturnType<typeof vi.fn>
  pairStart: ReturnType<typeof vi.fn>
  revoke: ReturnType<typeof vi.fn>
}

const OFF: RemoteState = { health: 'off', device: null }
const LISTENING: RemoteState = { health: 'listening', device: null }
const OFFER: RemotePairStartResult = {
  ok: true,
  host: '100.101.102.103',
  port: 9283,
  code: 'ab'.repeat(32),
  expiresAt: 0
}

let unsubscribed = 0

function stubRemote(
  first: RemoteState,
  over: Partial<Record<'setEnabled' | 'pairStart' | 'revoke', unknown>> = {}
): Rig {
  let listener: ((s: RemoteState) => void) | null = null
  const rig: Rig = {
    push: (s) => act(() => listener?.(s)),
    setEnabled: vi.fn(() => Promise.resolve(LISTENING)),
    pairStart: vi.fn(() => Promise.resolve({ ...OFFER, expiresAt: Date.now() + 120_000 })),
    revoke: vi.fn(() => Promise.resolve())
  }
  Object.assign(rig, over)
  ;(window as unknown as { remote: unknown }).remote = {
    getState: () => Promise.resolve(first),
    onState: (cb: (s: RemoteState) => void) => {
      listener = cb
      return () => void unsubscribed++
    },
    setEnabled: rig.setEnabled,
    pairStart: rig.pairStart,
    revoke: rig.revoke
  }
  return rig
}

beforeEach(() => {
  unsubscribed = 0
  stubSettings()
  stubThemes()
})
afterEach(() => {
  unmountRendered()
  resetSettingsPanel()
  delete (window as unknown as { remote?: unknown }).remote
  vi.useRealTimers()
})

async function openPhone(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  renderTracked(<SettingsPanel onClose={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Phone' }))
  await flush()
}

describe('Settings → Phone', () => {
  it('is the seventh category, after API', async () => {
    stubRemote(OFF)
    renderTracked(<SettingsPanel onClose={() => {}} />)
    const rows = screen.getAllByTestId(/^settings-category-/)
    expect(rows.at(-1)).toHaveTextContent('Phone')
    expect(rows.at(-2)).toHaveTextContent('API')
  })

  it('shows the Phone access switch off, the Off line, and no Pair button', async () => {
    const user = userEvent.setup()
    stubRemote(OFF)
    await openPhone(user)
    expect(screen.getByRole('switch', { name: 'Phone access' })).not.toBeChecked()
    expect(screen.getByTestId('settings-phone-health')).toHaveTextContent('Off')
    expect(screen.queryByRole('button', { name: 'Pair a phone' })).not.toBeInTheDocument()
    expect(screen.getByText('No phone paired')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
  })

  it.each([
    ['starting', 'Starting…'],
    ['listening', 'Listening on Tailscale'],
    ['no_tailscale', 'Tailscale not found'],
    ['port_in_use', 'Port in use'],
    ['failed', 'Could not start']
  ] as const)('says %s as "%s", with the switch on', async (health, line) => {
    const user = userEvent.setup()
    stubRemote({ health, device: null })
    await openPhone(user)
    expect(screen.getByTestId('settings-phone-health')).toHaveTextContent(line)
    expect(screen.getByRole('switch', { name: 'Phone access' })).toBeChecked()
  })

  it('offers Pair a phone only while listening', async () => {
    const user = userEvent.setup()
    stubRemote({ health: 'no_tailscale', device: null })
    await openPhone(user)
    expect(screen.queryByRole('button', { name: 'Pair a phone' })).not.toBeInTheDocument()
  })

  it('the switch sends the new value and the toast says Saved', async () => {
    const user = userEvent.setup()
    const rig = stubRemote(OFF)
    await openPhone(user)
    await user.click(screen.getByRole('switch', { name: 'Phone access' }))
    expect(rig.setEnabled).toHaveBeenCalledWith(true)
    await flush()
    expect(dialogToast('settings')?.title).toBe('Saved')
  })

  it('a switch main refuses says so, and the switch follows main, not the press', async () => {
    const user = userEvent.setup()
    stubRemote(OFF, { setEnabled: vi.fn(() => Promise.reject(new Error('boom'))) })
    await openPhone(user)
    await user.click(screen.getByRole('switch', { name: 'Phone access' }))
    await flush()
    expect(dialogToast('settings')?.title).toBe('Could not save Phone access.')
    expect(screen.getByRole('switch', { name: 'Phone access' })).not.toBeChecked()
  })

  it('a switch the disk refused (store_write_failed) shows the storage copy', async () => {
    const user = userEvent.setup()
    stubRemote(OFF, {
      setEnabled: vi.fn(() =>
        Promise.reject(
          new Error("Error invoking remote method 'remote:set-enabled': store_write_failed")
        )
      )
    })
    await openPhone(user)
    await user.click(screen.getByRole('switch', { name: 'Phone access' }))
    await flush()
    expect(dialogToast('settings')?.title).toBe(STORE_WRITE_FAILED_COPY)
  })

  it('a revoke the disk refused (store_write_failed) shows the storage copy', async () => {
    const user = userEvent.setup()
    stubRemote(
      { health: 'listening', device: { name: 'Pixel', pairedAt: 1, lastSeenAt: 1 } },
      {
        revoke: vi.fn(() =>
          Promise.reject(
            new Error("Error invoking remote method 'remote:revoke': store_write_failed")
          )
        )
      }
    )
    await openPhone(user)
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await user.click(screen.getByRole('button', { name: 'Confirm revoke' }))
    await flush()
    expect(dialogToast('settings')?.title).toBe(STORE_WRITE_FAILED_COPY)
  })

  it('follows a state push', async () => {
    const user = userEvent.setup()
    const rig = stubRemote(OFF)
    await openPhone(user)
    rig.push(LISTENING)
    expect(screen.getByTestId('settings-phone-health')).toHaveTextContent('Listening on Tailscale')
    expect(screen.getByRole('button', { name: 'Pair a phone' })).toBeVisible()
  })

  it('stops following pushes when the panel closes', async () => {
    const user = userEvent.setup()
    stubRemote(OFF)
    await openPhone(user)
    unmountRendered()
    expect(unsubscribed).toBeGreaterThan(0)
  })

  it('Pair a phone draws the QR code and counts the code down, then removes it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const rig = stubRemote(LISTENING)
    await openPhone(user)
    await user.click(screen.getByRole('button', { name: 'Pair a phone' }))
    await flush()
    expect(rig.pairStart).toHaveBeenCalledOnce()
    const qr = screen.getByRole('img', { name: 'Pairing code for the phone app' })
    expect(qr).toBeVisible()
    expect(screen.getByTestId('settings-phone-qr-path')).toHaveAttribute(
      'd',
      expect.stringMatching(/^M\d+ \d+h\d+v1h-\d+z/)
    )
    expect(screen.getByTestId('settings-phone-countdown')).toHaveTextContent(
      'Code expires in 120 s'
    )
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByTestId('settings-phone-countdown')).toHaveTextContent(
      'Code expires in 117 s'
    )
    await act(() => vi.advanceTimersByTimeAsync(118_000))
    expect(
      screen.queryByRole('img', { name: 'Pairing code for the phone app' })
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-phone-countdown')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pair a phone' })).toBeVisible()
  })

  it('the QR code goes away when a phone pairs', async () => {
    const user = userEvent.setup()
    const rig = stubRemote(LISTENING)
    await openPhone(user)
    await user.click(screen.getByRole('button', { name: 'Pair a phone' }))
    await flush()
    expect(screen.getByRole('img', { name: 'Pairing code for the phone app' })).toBeVisible()
    rig.push({
      health: 'listening',
      device: { name: 'Pixel', pairedAt: Date.now() + 1, lastSeenAt: Date.now() + 1 }
    })
    expect(
      screen.queryByRole('img', { name: 'Pairing code for the phone app' })
    ).not.toBeInTheDocument()
    expect(screen.getByText('Paired: Pixel')).toBeVisible()
  })

  it('a refused pairing says so and draws nothing', async () => {
    const user = userEvent.setup()
    stubRemote(LISTENING, {
      pairStart: vi.fn(() => Promise.resolve({ ok: false, code: 'remote_not_listening' }))
    })
    await openPhone(user)
    await user.click(screen.getByRole('button', { name: 'Pair a phone' }))
    await flush()
    expect(dialogToast('settings')?.title).toBe('Could not start pairing.')
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows Paired: <name> and Last contact, and Revoke arms before it sends', async () => {
    const user = userEvent.setup()
    const rig = stubRemote({
      health: 'listening',
      device: { name: 'Pixel', pairedAt: 1_000, lastSeenAt: 5_000 }
    })
    await openPhone(user)
    expect(screen.getByText('Paired: Pixel')).toBeVisible()
    expect(screen.getByTestId('settings-phone-last-contact')).toHaveTextContent(/^Last contact .+/)
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(rig.revoke).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirm revoke' }))
    expect(rig.revoke).toHaveBeenCalledOnce()
    await flush()
    rig.push(LISTENING)
    expect(screen.getByText('No phone paired')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
  })

  it('a revoke main refuses says so and stays armed', async () => {
    const user = userEvent.setup()
    stubRemote(
      { health: 'listening', device: { name: 'Pixel', pairedAt: 1, lastSeenAt: 1 } },
      { revoke: vi.fn(() => Promise.reject(new Error('boom'))) }
    )
    await openPhone(user)
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await user.click(screen.getByRole('button', { name: 'Confirm revoke' }))
    await flush()
    expect(dialogToast('settings')?.title).toBe('Could not revoke the phone.')
    expect(
      within(screen.getByTestId('settings-pane-phone')).getByText('Paired: Pixel')
    ).toBeVisible()
  })
})
