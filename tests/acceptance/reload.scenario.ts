// Acceptance scenario: a renderer reload does not end sessions (spec 2026-11-25 CUJ 3). Two live
// sessions; the page reloads; both are still live (the same claude processes) and both are listed
// on the board again. Launches two real claudes (local only).

import { test, expect } from '../e2e/fixtures'
import { boardSessionIds, claudePids } from '../e2e/support/board'

test.setTimeout(120000)

test('a renderer reload keeps both sessions live and listed', async ({
  app,
  page,
  launchSession
}) => {
  const electronPid = app.process().pid ?? 0

  const before = await test.step('Given two live sessions', async () => {
    await launchSession(page)
    await expect(page.locator('[data-testid="embedded-terminal"]')).toBeVisible({ timeout: 20000 })
    await page.locator('[data-testid="focused-back"]').click()
    await launchSession(page)
    await page.locator('[data-testid="focused-back"]').click()
    await expect.poll(() => boardSessionIds(page), { timeout: 20000 }).toHaveLength(2)
    await expect.poll(() => claudePids(electronPid).length, { timeout: 20000 }).toBe(2)
    return { ids: await boardSessionIds(page), pids: claudePids(electronPid) }
  })

  await test.step('When the renderer reloads', async () => {
    const loaded = page.waitForEvent('load', { timeout: 15000 })
    await page.evaluate(() => window.location.reload())
    await loaded
  })

  await test.step('Then both are live and listed', async () => {
    await expect.poll(() => boardSessionIds(page), { timeout: 20000 }).toEqual(before.ids)
    expect(claudePids(electronPid)).toEqual(before.pids)
  })
})
