// Acceptance scenario (F8): a template linked to a shortcut launches claude with the shortcut's
// text, expanded with the caller's values and resolved at each launch. Editing the shortcut in
// the Shortcuts dialog changes the next launch. Launches two real claudes and reads the prompt
// from each one's argv (the argument after `--`).

import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { API_TOKEN_FILENAME } from '../../src/main/api/apiToken'
import { E2E_PROFILE } from '../../src/main/profile'
import { test, expect } from '../e2e/fixtures'
import { argvOf, descendantCmdlines, isLaunchedClaude } from '../e2e/support/proc'

const API = `http://127.0.0.1:${E2E_PROFILE.apiPort}`
const TEMPLATE_ID = 'acceptance-prompt-template'
const SHORTCUT_ID = 'acceptance-prompt-shortcut'
// Written before the first request: the token store reads a valid file instead of minting one.
const TOKEN = 'c'.repeat(64)

test.use({
  extraSettings: { apiEnabled: true, apiPort: E2E_PROFILE.apiPort },
  seedFiles: {
    'claude-watcher-shortcuts.json': {
      shortcuts: {
        version: 3,
        shortcuts: [
          {
            id: SHORTCUT_ID,
            name: 'say a word',
            alias: 'say',
            text: 'Reply with the word $1.',
            workspaceId: null,
            favorite: false,
            params: [{ label: 'Word', pattern: '[a-z]+', maxLength: 20 }]
          }
        ]
      }
    },
    'claude-watcher-templates.json': {
      templates: {
        version: 1,
        templates: [
          {
            id: TEMPLATE_ID,
            name: 'acceptance prompt',
            cwd: tmpdir(),
            model: null,
            permissionMode: null,
            effort: null,
            workspaceId: null,
            initialPrompt: null,
            promptShortcutId: SHORTCUT_ID,
            params: [],
            favorite: false
          }
        ]
      }
    }
  }
})

test.setTimeout(150000)

/** The prompt argument (after `--`) of the claude that runs `sessionId`, or null until it spawned. */
function promptOf(rootPid: number, sessionId: string): string | null {
  for (const d of descendantCmdlines(rootPid)) {
    if (!isLaunchedClaude(d.cmdline)) continue
    const argv = argvOf(d.pid)
    if (!argv.includes(sessionId)) continue
    const at = argv.indexOf('--')
    if (at >= 0) return argv[at + 1] ?? null
  }
  return null
}

test('a template linked to a shortcut launches with the shortcut text as it is now', async ({
  page,
  app,
  appEnv
}) => {
  const rootPid = app.process().pid
  expect(rootPid, 'Electron main pid must be known to walk /proc').toBeTruthy()
  const auth = { authorization: `Bearer ${TOKEN}` }

  const create = async (name: string): Promise<string> => {
    const res = await fetch(`${API}/v1/sessions`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ templateId: TEMPLATE_ID, name, args: ['ok'] })
    })
    expect(res.status).toBe(201)
    return ((await res.json()) as { sessionId: string }).sessionId
  }

  await test.step('Given the API is up', async () => {
    writeFileSync(path.join(appEnv.dataDir, API_TOKEN_FILENAME), TOKEN)
    await expect
      .poll(async () => (await fetch(`${API}/v1/sessions`, { headers: auth })).status, {
        timeout: 20000
      })
      .toBe(200)
  })

  await test.step('When a caller creates a session with the value ok', async () => {
    const sessionId = await create('prompt-a')
    await expect
      .poll(() => promptOf(rootPid!, sessionId), { timeout: 30000 })
      .toBe('Reply with the word ok.')
  })

  await test.step('And the operator edits the shortcut text in the Shortcuts dialog', async () => {
    await expect(page.getByTestId('app-menu')).toBeVisible({ timeout: 20000 })
    await page.getByTestId('app-menu').click()
    await page.getByTestId('app-menu-shortcuts').click()
    await page.getByTestId(`shortcut-select-${SHORTCUT_ID}`).click()
    await page.getByTestId('shortcut-text-input').fill('Say the word $1.')
    await page.getByTestId('shortcut-save').click()
    await expect(page.getByTestId('shortcut-save')).toBeDisabled()
  })

  await test.step('Then the next create runs the new text', async () => {
    const sessionId = await create('prompt-b')
    await expect
      .poll(() => promptOf(rootPid!, sessionId), { timeout: 30000 })
      .toBe('Say the word ok.')
  })
})
