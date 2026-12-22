// Scripted sessions (spec 2026-12-21 "The guarded send core", step 4): the hub answers whether an
// AskUserQuestion prompt is open on a live card (`questionOpenFor`, the reducer's ST-2 check), so
// the guarded send's `card()` can refuse `input_not_ready` while one is. Driven through real hook
// POSTs on the real hub (`test/hubRig.ts`).
import { describe, it, expect, afterEach } from 'vitest'
import { disposeHub, ID, post, startHub } from './test/hubRig'

afterEach(disposeHub)

const hook = (name: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ session_id: ID, hook_event_name: name, ...extra })

describe('hub.questionOpenFor', () => {
  it('is false for a card with no prompt open', async () => {
    const { hub } = await startHub()
    expect(hub.questionOpenFor(ID)).toBe(false)
  })

  it('is false for an id no card holds', async () => {
    const { hub } = await startHub()
    expect(hub.questionOpenFor('bbbbbbbb-0000-4000-8000-00000000000b')).toBe(false)
  })

  it('is true while an AskUserQuestion opened by its PreToolUse is open', async () => {
    const { hub, port, token } = await startHub()
    const path = `/h/${token}/`
    await post(port, path, hook('UserPromptSubmit'))
    await post(
      port,
      path,
      hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'tu_q' })
    )
    expect(hub.questionOpenFor(ID)).toBe(true)
  })

  it('is false again once the question’s own PostToolUse closes it', async () => {
    const { hub, port, token } = await startHub()
    const path = `/h/${token}/`
    await post(
      port,
      path,
      hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'tu_q' })
    )
    await post(
      port,
      path,
      hook('PostToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'tu_q' })
    )
    expect(hub.questionOpenFor(ID)).toBe(false)
  })

  it('is false while a Bash permission prompt is open (not a question)', async () => {
    const { hub, port, token } = await startHub()
    const path = `/h/${token}/`
    await post(port, path, hook('PreToolUse', { tool_name: 'Bash', tool_use_id: 'tu_b' }))
    await post(port, path, hook('PermissionRequest', { tool_name: 'Bash' }))
    expect(hub.questionOpenFor(ID)).toBe(false)
  })
})
