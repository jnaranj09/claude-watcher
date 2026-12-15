// `POST /v1/sessions` with no launcher at all (SMOKE builds no hub): 503 `no_window`, and nothing
// is launched. A missing window is NOT this case: the hub's launch seam still answers then.
import { describe, it, expect } from 'vitest'
import { sessionsCreateCommand } from './sessionsCreate'
import { makeFakeContext, makeFakeSeam } from '../testSupport'
import type { Template } from '../../../shared/schemas/template'

const T: Template = {
  id: 'tpl',
  name: 'tickets',
  cwd: '/w',
  model: 'opus',
  permissionMode: null,
  effort: 'low',
  workspaceId: null,
  promptShortcutId: null,
  initialPrompt: 'Work',
  params: [],
  favorite: false
}

describe('sessions.create without a launcher', () => {
  it('answers 503 no_window and launches nothing', async () => {
    const seam = makeFakeSeam()
    const { ctx } = makeFakeContext({ seam, templates: [T], launcher: null })
    const result = await sessionsCreateCommand.handler!(ctx, {
      params: {},
      query: {},
      body: { templateId: 'tpl', name: 'n', args: [] }
    })
    expect(result).toMatchObject({ status: 503, code: 'no_window' })
    expect(seam.launches).toHaveLength(0)
  })
})
