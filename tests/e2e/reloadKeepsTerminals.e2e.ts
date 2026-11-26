// A renderer reload keeps every session pty alive and the board shows them again (spec
// 2026-11-25 §1, CUJ 3). Two sessions run and each is given a typed line; the page reloads
// (`window.location.reload()`, the real MessagePortMain 'close' of the old window sinks); then each
// terminal must show its old output again (the screen snapshot, §3) and each pty must still answer
// typed input.
//
// Launches two real claudes (local only, like launch.e2e.ts). Echo proof: the canvas is not
// readable, so a typed `!echo <token> > <file>` (claude's bash mode) must produce the file. If the
// reload left the old window sink on the pty, its ack flow control would pause the pty and the
// typed line would never run. Output proof: the same canvas is read back by selecting the screen
// (a mouse drag: claude does not turn mouse reporting on) and copying it through the context menu.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures'
import { boardSessionIds, CARD, claudePids } from './support/board'
import { waitForClaudeDescendant } from './support/proc'

test.setTimeout(240000)

/** The text of the visible terminal's screen: drag over it, then Copy from the context
 *  menu, then the OS clipboard as main sees it. */
async function readScreen(app: ElectronApplication, page: Page): Promise<string> {
  const screen = page.locator('[data-testid="embedded-terminal"]:visible .xterm-screen')
  const box = await screen.boundingBox()
  if (box === null) throw new Error('the terminal screen has no box')
  await app.evaluate(async ({ clipboard }) => clipboard.writeText(''))
  await page.mouse.move(box.x + 2, box.y + 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, box.y + box.height - 2, { steps: 5 })
  await page.mouse.up()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' })
  await page.getByRole('menuitem', { name: 'Copy' }).click()
  return app.evaluate(async ({ clipboard }) => clipboard.readText())
}

/** Type `!echo <token> > <file>` into the focused terminal until the file shows. A fresh temp
 *  folder first asks claude's folder-trust question (ArrowDown + Enter = "Yes"; nothing on a
 *  trusted folder); keys sent before claude is ready are lost, so the sequence repeats. */
async function echoThroughTerminal(page: Page, file: string, token: string): Promise<void> {
  const terminal = page.locator('[data-testid="embedded-terminal"]:visible')
  await expect(async () => {
    await terminal.click()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.keyboard.type(`!echo ${token} > ${file}`)
    await page.keyboard.press('Enter')
    await expect
      .poll(() => (existsSync(file) ? readFileSync(file, 'utf8') : null), { timeout: 8000 })
      .toBe(`${token}\n`)
  }).toPass({ timeout: 90000 })
}

test('after a renderer reload both session ptys live and still answer typed input', async ({
  app,
  page,
  appEnv,
  launchSession
}) => {
  const electronPid = app.process().pid ?? 0

  const pidsBefore = await test.step('Given two live sessions', async () => {
    await launchSession(page)
    await expect(page.locator('[data-testid="embedded-terminal"]')).toBeVisible({ timeout: 20000 })
    await echoThroughTerminal(page, join(appEnv.pickDir, 'echo-before-0'), 'cw-before-0')
    await page.locator('[data-testid="focused-back"]').click()
    await launchSession(page)
    await echoThroughTerminal(page, join(appEnv.pickDir, 'echo-before-1'), 'cw-before-1')
    await page.locator('[data-testid="focused-back"]').click()
    await expect.poll(() => boardSessionIds(page), { timeout: 20000 }).toHaveLength(2)
    await expect.poll(() => claudePids(electronPid).length, { timeout: 20000 }).toBe(2)
    return claudePids(electronPid)
  })

  await test.step('When the renderer reloads', async () => {
    const loaded = page.waitForEvent('load', { timeout: 15000 })
    await page.evaluate(() => window.location.reload())
    await loaded
  })

  await test.step('Then both sessions are on the board and no pty died', async () => {
    await expect.poll(() => boardSessionIds(page), { timeout: 20000 }).toHaveLength(2)
    await waitForClaudeDescendant(electronPid, 5000)
    expect(claudePids(electronPid)).toEqual(pidsBefore)
  })

  await test.step('And each terminal shows its earlier output again (the screen snapshot)', async () => {
    const ids = await boardSessionIds(page)
    const screens: string[] = []
    for (const id of ids) {
      await page.locator(`${CARD}[data-session-id="${id}"]`).first().click()
      await expect(page.locator('[data-testid="embedded-terminal"]:visible')).toBeVisible()
      await expect.poll(() => readScreen(app, page), { timeout: 20000 }).toMatch(/cw-before-\d/)
      screens.push(await readScreen(app, page))
      await page.locator('[data-testid="focused-back"]').click()
    }
    // Each session printed its own token before the reload: the two screens hold both.
    expect(screens.join('\n')).toContain('cw-before-0')
    expect(screens.join('\n')).toContain('cw-before-1')
  })

  await test.step('And both ptys still answer typed input', async () => {
    const ids = await boardSessionIds(page)
    expect(ids).toHaveLength(2)
    for (const [i, id] of ids.entries()) {
      await page.locator(`${CARD}[data-session-id="${id}"]`).first().click()
      await echoThroughTerminal(page, join(appEnv.pickDir, `echo-${i}`), `cw-reload-${i}`)
      await page.locator('[data-testid="focused-back"]').click()
    }
  })
})
