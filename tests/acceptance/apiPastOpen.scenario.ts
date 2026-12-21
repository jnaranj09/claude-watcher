// Acceptance scenario: a script lists the archived cards through the local API and reopens one by
// record id (spec 2026-12-21). Runs the production wiring the unit tests fake: index.ts's
// `pastSessions.list`/`open` binding and `LaunchIpc.openPast`. The reopened card lands in its
// record's workspace while the desktop keeps showing another one. Launches a real claude (local only).
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { API_TOKEN_FILENAME } from '../../src/main/api/apiToken'
import { E2E_PROFILE } from '../../src/main/profile'
import { test, expect } from '../e2e/fixtures'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import { givenLaunchedSession } from './given'
import {
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACES_FILE,
  type WorkspacesFile
} from '../../src/shared/schemas/workspace'

test.setTimeout(150000)

const API = `http://127.0.0.1:${E2E_PROFILE.apiPort}`
// Written before the first request: the token store reads a valid file instead of minting one.
const TOKEN = 'c'.repeat(64)
const AUTH = { authorization: `Bearer ${TOKEN}` }
const OTHER_ID = 'acceptance-other'
const WORKSPACES: WorkspacesFile = {
  ...DEFAULT_WORKSPACES_FILE,
  workspaces: [
    ...DEFAULT_WORKSPACES_FILE.workspaces,
    { id: OTHER_ID, name: 'Other', color: 'slate', defaultCwd: null }
  ]
}

test.use({
  extraSettings: { apiEnabled: true, apiPort: E2E_PROFILE.apiPort },
  // electron-store keeps the file under its key (`electronWorkspacesBlobStore.ts`).
  seedFiles: { 'claude-watcher-workspaces.json': { workspaces: WORKSPACES } }
})

test('a script reopens an archived card through the API without moving the desktop', async ({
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

  await test.step('And the desktop shows another workspace', async () => {
    await page.locator('[data-testid="workspace-switcher"]').click()
    await page.locator(`[data-testid="workspace-row-${OTHER_ID}"]`).click()
    await expect(page.locator('[data-testid="workspace-switcher"]')).toContainText('Other')
    await expect(page.locator('[data-testid="focused-layer"][data-active="true"]')).toHaveCount(0)
  })

  await test.step('When the script lists the Default workspace, the session is there', async () => {
    writeFileSync(path.join(appEnv.dataDir, API_TOKEN_FILENAME), TOKEN)
    const url = `${API}/v1/past-sessions?workspaceId=${DEFAULT_WORKSPACE_ID}`
    await expect
      .poll(async () => (await fetch(url, { headers: AUTH })).status, { timeout: 20000 })
      .toBe(200)
    const list = (await (await fetch(url, { headers: AUTH })).json()) as Array<{ id: string }>
    expect(list.map((r) => r.id)).toContain(s.sessionId)
  })

  await test.step('When the script reopens it, the answer names the same session', async () => {
    const res = await fetch(`${API}/v1/past-sessions/${s.sessionId}/open`, {
      method: 'POST',
      headers: AUTH
    })
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({
      sessionId: s.sessionId,
      workspaceId: DEFAULT_WORKSPACE_ID,
      terminalId: expect.stringMatching(/.+/)
    })
  })

  await test.step('Then the desktop still shows the other workspace, with no card focused', async () => {
    await expect(page.locator('[data-testid="workspace-switcher"]')).toContainText('Other')
    await expect(page.locator('[data-testid="workspace-elsewhere-count"]')).toHaveText('1', {
      timeout: 20000
    })
    await expect(page.locator('[data-column] [data-session-id]')).toHaveCount(0)
    await expect(page.locator('[data-testid="focused-layer"][data-active="true"]')).toHaveCount(0)
  })

  await test.step('And a second reopen is 409 already_open', async () => {
    const res = await fetch(`${API}/v1/past-sessions/${s.sessionId}/open`, {
      method: 'POST',
      headers: AUTH
    })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: { code: 'already_open' } })
  })

  await test.step('And the reopened card is on the board of its own workspace', async () => {
    await page.locator('[data-testid="workspace-switcher"]').click()
    await page.locator(`[data-testid="workspace-row-${DEFAULT_WORKSPACE_ID}"]`).click()
    await expect(page.locator(`[data-column] [data-session-id="${s.sessionId}"]`)).toHaveCount(1, {
      timeout: 10000
    })
  })
})
