// The "Given a session the operator launched" step most scenarios start from: `+ New session` →
// Pick a folder → confirm the name, then wait for the real claude and its board card.

import { readFileSync } from 'node:fs'
import type { ElectronApplication, Page } from '@playwright/test'
import { expect } from '../e2e/fixtures'
import {
  argvOf,
  descendantCmdlines,
  hookPathOf,
  isLaunchedClaude,
  waitForClaudeDescendant
} from '../e2e/support/proc'

export interface LaunchedSession {
  /** The launch-minted session id the board card carries. */
  sessionId: string
  /** The session's hook channel path (`/h/<token>/`). */
  hookPath: string
  electronPid: number
}

export async function givenLaunchedSession(
  app: ElectronApplication,
  page: Page,
  launchSession: (page: Page) => Promise<void>
): Promise<LaunchedSession> {
  const electronPid = app.process().pid
  if (electronPid === undefined) throw new Error('acceptance: the Electron main pid is unknown')
  await launchSession(page)
  await expect(page.locator('[data-testid="embedded-terminal"]')).toBeVisible({ timeout: 20000 })
  const card = page.locator('[data-column] [data-session-id]')
  await card.waitFor({ state: 'attached', timeout: 5000 })
  const sessionId = (await card.getAttribute('data-session-id')) ?? ''
  expect(sessionId, 'the board card must carry the launch-minted session id').not.toBe('')
  await waitForClaudeDescendant(electronPid, 20000)
  return { sessionId, hookPath: hookPathOf(electronPid, sessionId), electronPid }
}

/** What claude reads from one of its `--mcp-config` files: the server's URL and its header. */
export interface McpServerAuth {
  url: string
  authorization: string
}

/** The config files after `--mcp-config` on an argv (one flag, one file per server). */
function mcpConfigFiles(argv: readonly string[]): string[] {
  const at = argv.indexOf('--mcp-config')
  if (at < 0) return []
  const rest = argv.slice(at + 1)
  const end = rest.findIndex((a) => a.startsWith('--'))
  return end < 0 ? rest : rest.slice(0, end)
}

/** The server's URL and header in one config file, or null when it names another server. */
function serverAuthIn(file: string, serverName: string): McpServerAuth | null {
  const config = JSON.parse(readFileSync(file, 'utf8')) as {
    mcpServers?: Record<string, { url?: string; headers?: Record<string, string> }>
  }
  const server = config.mcpServers?.[serverName]
  const authorization = server?.headers?.Authorization
  if (server?.url === undefined || authorization === undefined) return null
  return { url: server.url, authorization }
}

/**
 * The URL and bearer the launched claude of `session` holds for the MCP server `serverName`, read
 * the way any same-user process could (like `hookPathOf`): the files after `--mcp-config` on its
 * argv, then the one whose `mcpServers` names that server. THROWS when none does.
 */
export function mcpServerAuthOf(session: LaunchedSession, serverName: string): McpServerAuth {
  for (const d of descendantCmdlines(session.electronPid)) {
    if (!isLaunchedClaude(d.cmdline)) continue
    const argv = argvOf(d.pid)
    if (!argv.includes(session.sessionId)) continue
    for (const file of mcpConfigFiles(argv)) {
      const auth = serverAuthIn(file, serverName)
      if (auth !== null) return auth
    }
  }
  throw new Error(`no launched claude runs that session with a ${serverName} --mcp-config file`)
}
