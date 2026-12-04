// Acceptance scenario: the phone lists a workspace's Past sessions and resumes one on the desktop
// (spec 2026-12-01 phone past sessions). Runs the production wiring the unit tests fake: index.ts's
// `pastSessions.list`/`open` binding and `LaunchIpc.openPast`. The resumed card lands in its
// record's workspace while the desktop keeps showing another one. Launches a real claude (local only).
import { writeFileSync } from 'node:fs'
import { test, expect } from '../e2e/fixtures'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import { pairedPhone, turnPhoneAccessOn } from './fakePhone'
import { givenLaunchedSession } from './given'
import type { MainFrame } from '../../src/shared/remote/protocol'
import {
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACES_FILE,
  type WorkspacesFile
} from '../../src/shared/schemas/workspace'

test.setTimeout(150000)

const OTHER_ID = 'acceptance-other'
const WORKSPACES: WorkspacesFile = {
  ...DEFAULT_WORKSPACES_FILE,
  workspaces: [
    ...DEFAULT_WORKSPACES_FILE.workspaces,
    { id: OTHER_ID, name: 'Other', color: 'slate', defaultCwd: null }
  ]
}

// electron-store keeps the file under its key (`electronWorkspacesBlobStore.ts`).
test.use({ seedFiles: { 'claude-watcher-workspaces.json': { workspaces: WORKSPACES } } })

test('the phone resumes an archived session into its own workspace without moving the desktop', async ({
  app,
  page,
  appEnv,
  launchSession
}) => {
  const s = await test.step('Given an archived session that had a conversation', async () => {
    const launched = await givenLaunchedSession(app, page, launchSession)
    // claude writes its transcript on the first prompt; a session with none gets no record.
    const common = hookCommon(launched.sessionId, appEnv.pickDir)
    writeFileSync(common.transcript_path ?? '', '')
    const status = await postHook(launched.hookPath, {
      ...common,
      hook_event_name: 'Stop',
      stop_hook_active: false,
      last_assistant_message: 'Done.'
    })
    expect(status).toBe(200)
    await page.locator('[data-testid="focused-archive"]').click()
    await expect(
      page.locator(`[data-column] [data-session-id="${launched.sessionId}"]`)
    ).toHaveCount(0)
    return launched
  })

  const frames: MainFrame[] = []

  const phone =
    await test.step('And a paired phone, while the desktop shows another workspace', async () => {
      await turnPhoneAccessOn(page)
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-testid="settings-overlay"]')).toHaveCount(0)
      const paired = await pairedPhone(page, frames)
      await page.locator('[data-testid="workspace-switcher"]').click()
      await page.locator(`[data-testid="workspace-row-${OTHER_ID}"]`).click()
      await expect(page.locator('[data-testid="workspace-switcher"]')).toContainText('Other')
      await expect(page.locator('[data-testid="focused-layer"][data-active="true"]')).toHaveCount(0)
      return paired
    })

  await test.step('When the phone lists the Default workspace, the session is there', async () => {
    const answer = await phone.rpc('past.list', { workspaceId: DEFAULT_WORKSPACE_ID })
    expect(answer).toMatchObject({
      type: 'rpc.result',
      ok: true,
      output: { sessions: [expect.objectContaining({ id: s.sessionId })] }
    })
  })

  await test.step('When the phone opens it, the answer names its new terminal', async () => {
    const answer = await phone.rpc('past.open', { id: s.sessionId })
    expect(answer).toMatchObject({
      type: 'rpc.result',
      ok: true,
      output: { terminalId: expect.stringMatching(/.+/) }
    })
  })

  await test.step('Then the desktop still shows the other workspace, with no card focused', async () => {
    await expect(page.locator('[data-testid="workspace-switcher"]')).toContainText('Other')
    await expect(page.locator('[data-testid="workspace-elsewhere-count"]')).toHaveText('1', {
      timeout: 20000
    })
    await expect(page.locator('[data-column] [data-session-id]')).toHaveCount(0)
    // Kept-alive frames stay mounted; only the active focused layer is the view.
    await expect(page.locator('[data-testid="focused-layer"][data-active="true"]')).toHaveCount(0)
  })

  await test.step('And a second open is already_open', async () => {
    const answer = await phone.rpc('past.open', { id: s.sessionId })
    expect(answer).toMatchObject({
      type: 'rpc.result',
      ok: false,
      status: 409,
      code: 'already_open'
    })
  })

  await test.step('And the resumed card is on the board of its own workspace', async () => {
    await page.locator('[data-testid="workspace-switcher"]').click()
    await page.locator(`[data-testid="workspace-row-${DEFAULT_WORKSPACE_ID}"]`).click()
    await expect(page.locator(`[data-column] [data-session-id="${s.sessionId}"]`)).toHaveCount(1, {
      timeout: 10000
    })
  })

  phone.close()
})
