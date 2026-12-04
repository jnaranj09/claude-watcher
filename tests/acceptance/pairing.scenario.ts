// Acceptance scenario: pairing a phone and revoking it (spec 2026-11-25 CUJ 5, §6). The operator
// turns Phone access on, asks for a QR code, a phone claims the code and connects, then the
// operator revokes it and the phone's socket ends with 4401. No claude is launched; the remote
// server binds 127.0.0.1 in the e2e profile (the only profile that may, remoteBind.guard).
// The phone is played by `ws` and `fetch`; the code is read through the same IPC the QR uses,
// because a test cannot read the picture.

import { WebSocket } from 'ws'
import { REMOTE_PORTS } from '../../src/main/profile'
import { test, expect } from '../e2e/fixtures'

const REMOTE = `127.0.0.1:${REMOTE_PORTS.e2e}`

test.setTimeout(90000)

test('pairing shows a QR code, a phone connects with its token, and Revoke ends it with 4401', async ({
  page
}) => {
  await test.step('Given Phone access is on and listening', async () => {
    await page.getByTestId('app-menu').click()
    await page.getByTestId('app-menu-settings').click()
    await page.getByTestId('settings-category-phone').getByRole('button').click()
    await expect(page.getByTestId('settings-phone-health')).toHaveText('Off')
    await page.getByRole('switch', { name: 'Phone access' }).click()
    await expect(page.getByTestId('settings-phone-health')).toHaveText('Listening on Tailscale', {
      timeout: 20000
    })
    await expect(page.getByText('No phone paired')).toBeVisible()
  })

  await test.step('When the operator presses Pair a phone', async () => {
    await page.getByRole('button', { name: 'Pair a phone' }).click()
    await expect(page.getByRole('img', { name: 'Pairing code for the phone app' })).toBeVisible()
    await expect(page.getByTestId('settings-phone-countdown')).toContainText('Code expires in')
  })

  const phone = await test.step('And a phone claims a code and connects', async () => {
    // A fresh code through the same IPC the button uses: the picture cannot be read by a test.
    const offer = await page.evaluate(() => window.remote.pairStart())
    expect(offer.ok).toBe(true)
    const { code } = offer as { code: string }
    const claim = await fetch(`http://${REMOTE}/v1/remote/pair`, {
      method: 'POST',
      body: JSON.stringify({ code, deviceName: 'Pixel' })
    })
    expect(claim.status).toBe(200)
    const { token } = (await claim.json()) as { token: string }
    const ws = new WebSocket(`ws://${REMOTE}/v1/remote`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)))
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve())
      ws.on('error', reject)
    })
    return { token, closed }
  })

  await test.step('Then the desktop shows the paired phone and no QR code', async () => {
    await expect(page.getByText('Paired: Pixel')).toBeVisible()
    await expect(page.getByTestId('settings-phone-last-contact')).toBeVisible()
    await expect(page.getByRole('img', { name: 'Pairing code for the phone app' })).toBeHidden()
  })

  await test.step('When the operator revokes it', async () => {
    await page.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Confirm revoke' }).click()
  })

  await test.step('Then the phone is closed with 4401 and cannot connect again', async () => {
    expect(await phone.closed).toBe(4401)
    await expect(page.getByText('No phone paired')).toBeVisible()
    const status = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://${REMOTE}/v1/remote`, {
        headers: { Authorization: `Bearer ${phone.token}` }
      })
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0))
      ws.on('open', () => resolve(200))
      ws.on('error', () => {})
    })
    expect(status).toBe(401)
  })
})
