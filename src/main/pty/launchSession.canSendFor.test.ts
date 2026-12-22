// Scripted sessions (ADR 0005, F18 Task 6): `canSendFor` when two launch recipes share a last
// session id (two resumes of the same record): the terminal bound to the id now answers; with
// none bound, the newest recipe does.
import { describe, expect, it } from 'vitest'
import { createLaunchService } from './launchSession'
import { createLaunchedSet } from './launchedSet'

const X = 'sess-X'

/** Recipe A (can send) and the newer recipe B (cannot) both last ran X; neither is bound. */
function twoRecipes(): { svc: ReturnType<typeof createLaunchService>; a: string } {
  let n = 0
  const svc = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: () => ({ file: '/bin/true' }),
    newTerminalId: () => `term-${++n}`
  })
  const { terminalId: a } = svc.launch({ cwd: '/w', name: 'a', resumeSessionId: X, canSend: true })
  svc.mintSpawn(a)
  svc.unbind(a)
  const { terminalId: b } = svc.launch({ cwd: '/w', name: 'b', resumeSessionId: X })
  svc.mintSpawn(b)
  svc.unbind(b)
  return { svc, a }
}

describe('canSendFor with two recipes on one session id', () => {
  it('none bound: the newest recipe answers', () => {
    const { svc } = twoRecipes()
    expect(svc.canSendFor(X)).toBe(false)
  })

  it('the older recipe bound again (its Reopen): the bound terminal answers', () => {
    const { svc, a } = twoRecipes()
    svc.mintSpawn(a)
    expect(svc.canSendFor(X)).toBe(true)
  })
})
