// Board and process probes shared by the reload specs (tests/e2e/reloadKeepsTerminals.e2e.ts,
// tests/acceptance/reload.scenario.ts).
import type { Page } from '@playwright/test'
import { descendantCmdlines, isLaunchedClaude } from './proc'

/** A board card carries its session id (a card can carry it on more than one element). */
export const CARD = '[data-column] [data-session-id]'

/** The distinct session ids on the board, sorted. */
export async function boardSessionIds(page: Page): Promise<string[]> {
  const ids = await page
    .locator(CARD)
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-session-id') ?? ''))
  return [...new Set(ids.filter((id) => id !== ''))].sort()
}

/** The pids of the claudes the app launched, sorted. */
export function claudePids(electronPid: number): number[] {
  return descendantCmdlines(electronPid)
    .filter((d) => isLaunchedClaude(d.cmdline))
    .map((d) => d.pid)
    .sort((a, b) => a - b)
}
