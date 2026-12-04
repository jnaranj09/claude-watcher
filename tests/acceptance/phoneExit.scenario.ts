// Acceptance scenario: Archive and Delete from the phone also clear the desktop (device pass D2).
// A phone stops a session's pty and removes it in main; the desktop window used to keep the
// terminal ("Starting…", a frozen pane that says `Sized for phone`) because only its own Archive
// and Delete clear the renderer's entry. Launches a real claude (local only).
import { test, expect } from '../e2e/fixtures'
import type { Page } from '@playwright/test'
import { pairedPhone, type FakePhone, terminalIdOf, turnPhoneAccessOn } from './fakePhone'
import { givenLaunchedSession } from './given'
import type { MainFrame } from '../../src/shared/remote/protocol'

test.setTimeout(120000)

/** The phone views the terminal at 50 x 20: main resizes the pty and the desktop pane knows. */
async function viewAtPhoneSize(phone: FakePhone, terminalId: string, page: Page): Promise<void> {
  const since = phone.mark()
  phone.send({ type: 'view', terminalId, cols: 50, rows: 20 })
  await phone.waitFor(
    (f) => f.type === 'terminal.snapshot' && f.terminalId === terminalId,
    'the snapshot of the viewed terminal',
    since
  )
  await expect(
    page.locator(`[data-testid="embedded-terminal"][data-terminal-id="${terminalId}"]`)
  ).toHaveAttribute('data-size-owner', 'phone', { timeout: 10000 })
}

const PHONE_STATES = [
  { viewed: 'that was not viewing it', prepare: async (): Promise<void> => {} },
  { viewed: 'that was viewing it', prepare: viewAtPhoneSize }
] as const

const VERBS = [
  { verb: 'archive', body: (terminalId: string) => ({ terminalId }) },
  {
    verb: 'delete',
    body: (terminalId: string, sessionId: string) => ({ terminalId, sessionId })
  }
] as const

for (const { verb, body } of VERBS) {
  for (const { viewed, prepare } of PHONE_STATES) {
    test(`${verb} from the phone ${viewed} leaves no terminal on the desktop`, async ({
      app,
      page,
      launchSession
    }) => {
      const s =
        await test.step('Given a session on the desktop and a paired phone that sees it', async () => {
          const launched = await givenLaunchedSession(app, page, launchSession)
          await page.locator('[data-testid="focused-back"]').click()
          await turnPhoneAccessOn(page)
          return launched
        })

      const frames: MainFrame[] = []
      const phone = await pairedPhone(page, frames)
      const snapshot = await phone.waitFor(
        (f) => f.type === 'state.snapshot' && f.sessions.some((x) => x.id === s.sessionId),
        'a snapshot with the session'
      )
      const terminalId = terminalIdOf(snapshot, s.sessionId)
      expect(terminalId).not.toBe('')
      await expect(
        page.locator(`[data-testid="embedded-terminal"][data-terminal-id="${terminalId}"]`)
      ).toHaveCount(1)

      await test.step('And, when it views the terminal, the pty is sized for the phone', async () => {
        await prepare(phone, terminalId, page)
      })

      await test.step(`When the phone sends ${verb}`, async () => {
        const answer = await phone.rpc(`sessions.${verb}`, body(terminalId, s.sessionId))
        expect(answer).toMatchObject({ type: 'rpc.result', ok: true })
      })

      await test.step('Then the desktop drops the terminal and shows no Starting banner', async () => {
        await expect(
          page.locator(`[data-testid="embedded-terminal"][data-terminal-id="${terminalId}"]`)
        ).toHaveCount(0, {
          timeout: 10000
        })
        await expect(page.getByText('Waiting for the session to start.')).toHaveCount(0)
        // The device repro: the frozen pane kept saying `Sized for phone`.
        await expect(page.locator('[data-testid="sized-for-phone"]')).toHaveCount(0)
        await expect(page.locator('[data-session-id]')).toHaveCount(0)
      })

      phone.close()
    })
  }
}
