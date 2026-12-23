// A fake phone for the acceptance scenarios: it pairs through the same IPC the QR code uses (a test
// cannot read the picture), connects over the remote port the e2e profile binds, and keeps every
// main frame so a scenario can wait for one that arrives AFTER something it did.
import { expect, type Page } from '@playwright/test'
import { WebSocket } from 'ws'
import { REMOTE_PORTS } from '../../src/main/profile'
import type { FileOffer } from '../../src/shared/remote/files'
import {
  MainFrameSchema,
  PROTOCOL_VERSION,
  type MainFrame,
  type PhoneFrame
} from '../../src/shared/remote/protocol'

/** Settings -> Phone: turn `Phone access` on and wait until the server listens. */
export async function turnPhoneAccessOn(page: Page): Promise<void> {
  await page.getByTestId('app-menu').click()
  await page.getByTestId('app-menu-settings').click()
  await page.getByTestId('settings-category-phone').getByRole('button').click()
  await page.getByRole('switch', { name: 'Phone access' }).click()
  await expect(page.getByTestId('settings-phone-health')).toHaveText('Listening on Tailscale', {
    timeout: 20000
  })
}

/** The e2e profile's remote server (`host:port`): the socket, and the file routes over HTTP. */
export const REMOTE = `127.0.0.1:${REMOTE_PORTS.e2e}`

/** A paired phone: every main frame it gets is kept, and `waitFor` resolves on the first match. */
export interface FakePhone {
  /** The device token the pairing gave: the file routes' bearer. */
  token: string
  /** Every frame as main wrote it, before the schema: for what a frame must NOT hold. */
  raw: () => unknown[]
  send: (frame: PhoneFrame) => void
  /** How many frames have arrived so far: pass it to `waitFor` to look only at later ones. */
  mark: () => number
  waitFor: (
    match: (frame: MainFrame) => boolean,
    what: string,
    since?: number
  ) => Promise<MainFrame>
  close: () => void
  /** A remote command: resolves with its `rpc.result` frame. */
  rpc: (command: string, body: unknown) => Promise<MainFrame>
}

export async function pairedPhone(page: Page, frames: MainFrame[]): Promise<FakePhone> {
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
  const raw: unknown[] = []
  ws.on('message', (data) => {
    const json: unknown = JSON.parse(String(data))
    raw.push(json)
    const parsed = MainFrameSchema.safeParse(json)
    if (parsed.success) frames.push(parsed.data)
    waiters.forEach((wake) => wake())
  })
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve())
    ws.on('error', reject)
  })
  const send = (frame: PhoneFrame): void => ws.send(JSON.stringify(frame))
  send({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'acceptance' })
  let nextId = 0
  const wait = (
    match: (frame: MainFrame) => boolean,
    what: string,
    since = 0
  ): Promise<MainFrame> =>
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
  return {
    token,
    raw: () => raw,
    send,
    rpc: (command, body) => {
      const id = `a${++nextId}`
      const since = frames.length
      send({ type: 'rpc', id, command, input: { body } })
      return wait((f) => f.type === 'rpc.result' && f.id === id, `the answer to ${command}`, since)
    },
    close: () => ws.close(),
    mark: () => frames.length,
    waitFor: wait
  }
}

/** The terminal id the snapshot gives the session ('' when it is not in it). */
export function terminalIdOf(frame: MainFrame, sessionId: string): string {
  if (frame.type !== 'state.snapshot') return ''
  return frame.sessions.find((x) => x.id === sessionId)?.terminalId ?? ''
}

/** The terminal id a `session.updated` delta gives the session ('' when it is another frame). */
export function terminalIdOfDelta(frame: MainFrame, sessionId: string): string {
  if (frame.type !== 'state.delta' || frame.delta.type !== 'session.updated') return ''
  return frame.delta.id === sessionId ? frame.delta.terminalId : ''
}

/** The offer named `name` in a `files.offers` frame, or undefined. */
export function offerNamed(frame: MainFrame, name: string): FileOffer | undefined {
  if (frame.type !== 'files.offers') return undefined
  return frame.offers.find((o) => o.name === name)
}
