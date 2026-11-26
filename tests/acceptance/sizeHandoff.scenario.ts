// Acceptance scenario: the size handoff between the desktop and the phone (spec 2026-11-25 CUJ 2,
// Goal 3, §4). A session is open on the desktop; the phone views its terminal, so the pty takes the
// phone's size and the pane says `Sized for phone`; the phone lets go and the pty goes back to the
// desktop's size. Launches a real claude (local only).
//
// There is no phone yet, so a fake one views the terminal through the e2e profile's hook
// (`window.drive.fakePhoneView`, `ipc/registerDriveIpc.ts`: registered in the drive and e2e profiles
// only).
import { test, expect } from '../e2e/fixtures'
import { execFileSync } from 'node:child_process'
import { readlinkSync } from 'node:fs'
import { claudePids } from '../e2e/support/board'
import { givenLaunchedSession } from './given'

test.setTimeout(120000)

/** The pty size claude's terminal has now, `cols x rows`, read off its slave device. */
function ptySizeOf(electronPid: number): string {
  const pid = claudePids(electronPid)[0]
  if (pid === undefined) throw new Error('no launched claude to read a pty size from')
  const slave = readlinkSync(`/proc/${pid}/fd/0`)
  const [rows, cols] = execFileSync('stty', ['-F', slave, 'size'], { encoding: 'utf8' })
    .trim()
    .split(' ')
  return `${cols}x${rows}`
}

test('the pty takes the phone size while it views the terminal, and the desktop size back after', async ({
  app,
  page,
  launchSession
}) => {
  const { electronPid } = await givenLaunchedSession(app, page, launchSession)
  const pane = page.locator('[data-testid="embedded-terminal"]')
  const terminalId = (await pane.getAttribute('data-terminal-id')) ?? ''

  const desktop = await test.step('Given the terminal at the desktop size', async () => {
    await expect(pane).toHaveAttribute('data-size-owner', 'desktop')
    const size = ptySizeOf(electronPid)
    expect(size).not.toBe('50x20')
    return size
  })

  await test.step('When the phone views the terminal at 50 x 20', async () => {
    await page.evaluate(([id]) => window.drive?.fakePhoneView(id ?? null, 50, 20), [
      terminalId
    ] as const)
  })

  await test.step('Then the pty has the phone size and the pane says so', async () => {
    await expect.poll(() => ptySizeOf(electronPid), { timeout: 10000 }).toBe('50x20')
    await expect(pane).toHaveAttribute('data-size-owner', 'phone')
    await expect(page.locator('[data-testid="sized-for-phone"]')).toHaveText('Sized for phone')
  })

  await test.step('When the phone lets go of the terminal', async () => {
    await page.evaluate(() => window.drive?.fakePhoneView(null, 50, 20))
  })

  await test.step('Then the pty is back at the desktop size and the line is gone', async () => {
    await expect.poll(() => ptySizeOf(electronPid), { timeout: 10000 }).toBe(desktop)
    await expect(pane).toHaveAttribute('data-size-owner', 'desktop')
    await expect(page.locator('[data-testid="sized-for-phone"]')).toHaveCount(0)
  })
})
