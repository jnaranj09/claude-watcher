// Invariant I5 of a template's prompt from a shortcut (spec 2026-12-14 "Invariants", owner G9):
// only the first mint of a launch passes its initial prompt; every later mint passes none,
// whichever caller mints first (`launchAndSpawn`, `terminal:open` case (b) and `respawnDead` all
// mint through `mintSpawn`). Property over a durable override with and without a prompt and 1..5
// mints. LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { createLaunchService, type MintedLaunchSpawn } from './launchSession'
import { createLaunchedSet } from './launchedSet'

/** A launch service whose spawn factory records the prompt (its 4th argument) of every spawn. */
function makeService(): {
  svc: ReturnType<typeof createLaunchService>
  spawnedPrompts: (string | null)[]
} {
  const spawnedPrompts: (string | null)[] = []
  let minted = 0
  const svc = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: (_sessionId, _displayName, _flags, initialPrompt) => {
      spawnedPrompts.push(initialPrompt)
      return { file: '/bin/bash', args: ['-l', '-c', 'claude'] }
    },
    newTerminalId: () => 't-1',
    newSessionId: () => `sess-${++minted}`
  })
  return { svc, spawnedPrompts }
}

/** What a mint handed back as its prompt; `no_mint` when the service minted nothing. */
function mintedPrompt(m: MintedLaunchSpawn | null): string | null {
  return m === null ? 'no_mint' : m.initialPrompt
}

describe('only the first mint of a launch runs its prompt (I5)', () => {
  it('recorded prompts are [initialPrompt, null, null, …] and each mint echoes its own', () => {
    fc.assert(
      fc.property(
        fc.option(fc.string(), { nil: null }),
        fc.integer({ min: 1, max: 5 }),
        (initialPrompt, mints) => {
          const { svc, spawnedPrompts } = makeService()
          const { terminalId } = svc.launch({ cwd: '/w', name: 'n', initialPrompt })
          const minted = Array.from({ length: mints }, () => svc.mintSpawn(terminalId))
          const expected = [initialPrompt, ...Array.from({ length: mints - 1 }, () => null)]
          expect(spawnedPrompts).toEqual(expected)
          expect(minted.map(mintedPrompt)).toEqual(expected)
        }
      ),
      { numRuns: 300 }
    )
  })
})
