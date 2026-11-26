// Acceptance scenario: approve a permission prompt from the phone (spec 2026-11-25 CUJ 1, Goal 1).
// A session waits for permission; a phone views its terminal and sends `ALLOW_KEY` as one `input`
// frame; the session is Working again and main logs `permission_answered_key source=phone`. Launches
// a real claude (local only). The phone is played by `ws`, as in pairing.scenario.ts; the pairing
// code is read through the same IPC the QR uses, because a test cannot read the picture.

import type { Page } from '@playwright/test'
import { WebSocket } from 'ws'
import { REMOTE_PORTS } from '../../src/main/profile'
import { MainFrameSchema, type MainFrame, type PhoneFrame } from '../../src/shared/remote/protocol'
import { ALLOW_KEY } from '../../src/shared/remote/keys'
import { test, expect } from '../e2e/fixtures'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import { givenLaunchedSession } from './given'

test.setTimeout(120000)

const REMOTE = `127.0.0.1:${REMOTE_PORTS.e2e}`

/** A paired phone: every main frame it gets is kept, and `waitFor` resolves on the first match. */
interface FakePhone {
  send: (frame: PhoneFrame) => void
  /** How many frames have arrived so far: pass it to `waitFor` to look only at later ones. */
  mark: () => number
  waitFor: (
    match: (frame: MainFrame) => boolean,
    what: string,
    since?: number
  ) => Promise<MainFrame>
  close: () => void
}

async function pairedPhone(page: Page, frames: MainFrame[]): Promise<FakePhone> {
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
  const waiters = new Set<() => void>()
  ws.on('message', (data) => {
    const parsed = MainFrameSchema.safeParse(JSON.parse(String(data)))
    if (parsed.success) frames.push(parsed.data)
    waiters.forEach((wake) => wake())
  })
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve())
    ws.on('error', reject)
  })
  const send = (frame: PhoneFrame): void => ws.send(JSON.stringify(frame))
  send({ type: 'hello', protocolVersion: 1, appVersion: 'acceptance' })
  return {
    send,
    close: () => ws.close(),
    mark: () => frames.length,
    waitFor: (match, what, since = 0) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no frame: ${what}`)), 15000)
        const check = (): void => {
          const found = frames.slice(since).find(match)
          if (found === undefined) return
          clearTimeout(timer)
          waiters.delete(check)
          resolve(found)
        }
        waiters.add(check)
        check()
      })
  }
}

/** The terminal id the snapshot gives the session ('' when it is not in it). */
function terminalIdOf(frame: MainFrame, sessionId: string): string {
  if (frame.type !== 'state.snapshot') return ''
  return frame.sessions.find((x) => x.id === sessionId)?.terminalId ?? ''
}

test('Allow from the phone answers the prompt: the session is Working and source=phone is logged', async ({
  app,
  page,
  appEnv,
  mainLog,
  launchSession
}) => {
  const s = await test.step('Given a session that waits for permission', async () => {
    const launched = await givenLaunchedSession(app, page, launchSession)
    const status = await postHook(launched.hookPath, {
      ...hookCommon(launched.sessionId, appEnv.pickDir),
      hook_event_name: 'Notification',
      notification_type: 'permission_prompt',
      message: 'Claude needs your permission to use Bash'
    })
    expect(status).toBe(200)
    await page.locator('[data-testid="focused-back"]').click()
    await expect(
      page.locator(`[data-column="needs-you"] [data-session-id="${launched.sessionId}"]`)
    ).toBeVisible({ timeout: 5000 })
    return launched
  })

  const frames: MainFrame[] = []

  const { phone, terminalId } =
    await test.step('And a paired phone that sees it as NeedsPermission', async () => {
      await page.getByTestId('app-menu').click()
      await page.getByTestId('app-menu-settings').click()
      await page.getByTestId('settings-category-phone').getByRole('button').click()
      await page.getByRole('switch', { name: 'Phone access' }).click()
      await expect(page.getByTestId('settings-phone-health')).toHaveText('Listening on Tailscale', {
        timeout: 20000
      })
      const connected = await pairedPhone(page, frames)
      const snapshot = await connected.waitFor(
        (f) =>
          f.type === 'state.snapshot' &&
          f.sessions.some((x) => x.id === s.sessionId && x.status === 'NeedsPermission'),
        'a snapshot with the session in NeedsPermission'
      )
      return { phone: connected, terminalId: terminalIdOf(snapshot, s.sessionId) }
    })

  expect(terminalId).not.toBe('')
  let sentAt = 0

  await test.step('When the phone views the terminal and sends ALLOW_KEY', async () => {
    const beforeView = phone.mark()
    phone.send({ type: 'view', terminalId, cols: 50, rows: 20 })
    await phone.waitFor(
      (f) => f.type === 'terminal.snapshot' && f.terminalId === terminalId,
      'the snapshot of this terminal',
      beforeView
    )
    // Only frames after the key count as its answer: an earlier Working delta must not pass.
    sentAt = phone.mark()
    phone.send({ type: 'input', terminalId, data: ALLOW_KEY })
  })

  await test.step('Then the session is Working on the phone', async () => {
    await phone.waitFor(
      (f) =>
        f.type === 'state.delta' &&
        f.delta.type === 'session.updated' &&
        f.delta.id === s.sessionId &&
        f.delta.status === 'Working',
      'a delta with the session Working, after the key',
      sentAt
    )
  })

  await test.step('And main logged the answer as coming from the phone', async () => {
    await expect
      .poll(() =>
        mainLog
          .lines()
          .some((l) =>
            l.includes(`code=permission_answered_key session=${s.sessionId} source=phone`)
          )
      )
      .toBe(true)
  })

  phone.close()
})
